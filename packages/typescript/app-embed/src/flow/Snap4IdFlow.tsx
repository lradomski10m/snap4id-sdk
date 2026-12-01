import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { Consent, DoneScreen, HostCopy, HostTheme } from '@snap4id-sdk/embed-protocol';
import type { Snap4IdClient } from '../core/client';
import type { FlowProps } from '../core/config';
import { buildLaunchUrl } from '../core/launch';
import { BackAction } from '../core/navigation';
import { CloseReason, type SessionState } from '../core/session';
import { useSnap4IdSession } from './use-session';
import { Snap4IdWebView } from './webview';

export type FlowCloseReason = (typeof CloseReason)[keyof typeof CloseReason];

export interface Snap4IdFlowProps {
  client: Snap4IdClient;
  /** Resume this job (on the origin and partner it was created on); omitted = a new job. */
  jobId?: string;
  /** Absent => no consent in `hello` => the page keeps analytics off. Never marketing. */
  consent?: Consent;
  /** Per-session override of the page's done screen. */
  doneScreen?: DoneScreen;
  /** Save / Share offered to the page; default both, when the device supports them. */
  capabilities?: { save?: boolean; share?: boolean };
  /**
   * Partner-theme overrides for this session (`hello.theme`): merged over the client config's `theme` and then,
   * by the page, over your embed config theme (this wins per key). Taken when the flow mounts.
   */
  theme?: HostTheme;
  /** Text overrides for this session (`hello.copy`, ids `HOST_COPY_IDS`); wins per id over the client config's. */
  copy?: HostCopy;
  /**
   * The flow is done: the page closed (`page`), a fatal error (`fatal`, after `onError`), or Android back with no page
   * history (`back`). Unmount the flow.
   */
  onClose(reason: { reason: FlowCloseReason }): void;
  /** Page step, title and back history (for the app's header). */
  onStateChange?(state: SessionState): void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Development: the fake page's `?auto=1`. */
  auto?: boolean;
  /** Development: remote debugging of the page. */
  debuggable?: boolean;
  /** The page failed to load (network, HTTP error); informational, the flow stays open. */
  onLoadError?(message: string): void;
}

/**
 * Snap4ID in a WebView: opens `{origin}/embed/{partner}` (or `/job/{id}` to resume) after the origin
 * policy allowed it, injects the host shim before the page's scripts, answers the bridge through the client's
 * session (purchases, delivery through `onCompleted`, save / share), forwards Android back to the page while it can
 * go back, reloads the job's resume URL when the web content process is lost, and sends a consent-changed message
 * when the `consent` prop changes.
 */
export function Snap4IdFlow(props: Snap4IdFlowProps) {
  const {
    client,
    jobId,
    consent,
    doneScreen,
    capabilities,
    theme,
    copy,
    auto,
    debuggable,
    testID = 'snap4id-flow',
  } = props;
  const callbacks = useRef(props);
  useEffect(() => {
    callbacks.current = props;
  });
  const closed = useRef(false);
  const close = (reason: FlowCloseReason) => {
    if (closed.current) return;
    closed.current = true;
    callbacks.current.onClose({ reason });
  };

  const flowProps: FlowProps = {
    ...(consent ? { consent } : {}),
    ...(doneScreen ? { doneScreen } : {}),
    ...(capabilities ? { capabilities } : {}),
    ...(theme ? { theme } : {}),
    ...(copy ? { copy } : {}),
  };
  const { ref, launch, session, rejected, launchError } = useSnap4IdSession({
    client,
    ...(jobId ? { jobId } : {}),
    ...(auto ? { auto } : {}),
    props: flowProps,
  });

  // A lost web content process reloads the page at the job's resume URL (or the launch URL before a job exists).
  const [reload, setReload] = useState<{ uri: string; count: number }>();
  const onProcessGone = () => {
    if (!launch) return;
    const resumeJob = session?.state.jobId ?? jobId;
    const uri = resumeJob
      ? buildLaunchUrl(launch.origin, launch.partnerId, { jobId: resumeJob, ...(auto ? { auto } : {}) })
      : launch.url;
    setReload((current) => ({ uri, count: (current?.count ?? 0) + 1 }));
  };

  useEffect(() => {
    if (rejected || launchError) close(CloseReason.fatal);
  }, [rejected, launchError]);

  useEffect(() => {
    if (!session) return undefined;
    const stops = [
      session.events.on('state', (next) => callbacks.current.onStateChange?.(next)),
      session.events.on('close', ({ reason }) => close(reason)),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [session]);

  // A consent change after mount goes to the page (as a consent-changed message once it said hello).
  const statistics = consent?.statistics;
  const firstConsent = useRef(true);
  useEffect(() => {
    if (firstConsent.current) {
      firstConsent.current = false;
      return;
    }
    if (session) void session.notifyConsent(typeof statistics === 'boolean' ? { statistics } : {});
  }, [session, statistics]);

  // Android back goes to the page while it can go back, else closes the flow.
  useEffect(() => {
    if (Platform.OS !== 'android' || !session) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      void session.back().then((action) => {
        if (action === BackAction.close) close(CloseReason.back);
      });
      return true;
    });
    return () => subscription.remove();
  }, [session]);

  return (
    <View style={[styles.flow, props.style]} testID={testID}>
      {launch && session ? (
        <Snap4IdWebView
          key={reload?.count ?? 0}
          launch={launch}
          {...(reload ? { uri: reload.uri } : {})}
          session={session}
          webviewRef={ref}
          testID={`${testID}-webview`}
          debuggable={debuggable === true}
          onProcessGone={onProcessGone}
          {...(props.onLoadError ? { onLoadError: (message: string) => callbacks.current.onLoadError?.(message) } : {})}
        />
      ) : rejected || launchError ? null : (
        <ActivityIndicator style={styles.flow} testID={`${testID}-loading`} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flow: { flex: 1 },
});
