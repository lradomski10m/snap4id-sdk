import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { deliverScript } from '@snap4id-sdk/embed-protocol';
import type { Snap4IdClient } from '../core/client';
import { componentError, ComponentErrorCode } from '../core/errors';
import type { Launch } from '../core/launch';
import type { HostSession } from '../core/session';
import { Snap4IdWebView, type WebViewHandle } from './webview';

/** How long one hidden resume session may take before the next job gets its turn (every wait is bounded). */
export const RESUME_TIMEOUT_MS = 60_000;

/** Why a resumed job's hidden session ended (`onSettled`). */
export const ResumeEnd = {
  /** A job.completed for the job was handled (delivered, duplicate, or the app's callback failed). */
  delivered: 'delivered',
  /** The page closed the session (done, or a fatal error). */
  closed: 'closed',
  /** The page did not load. */
  loadFailed: 'load-failed',
  /** RESUME_TIMEOUT_MS passed. */
  timedOut: 'timed-out',
} as const;
export type ResumeEnd = (typeof ResumeEnd)[keyof typeof ResumeEnd];

export interface Snap4IdResumeProps {
  client: Snap4IdClient;
  /** Jobs to reopen, in order; default: `client.resumeQueue` (recovery, approved purchases, expired links). */
  jobIds?: string[];
  /** Called once per job when its hidden session ended; the job then leaves `client.resumeQueue`. */
  onSettled?(jobId: string, end: ResumeEnd): void;
  timeoutMs?: number;
  /** Remote debugging of the hidden pages (debug builds only). */
  debuggable?: boolean;
}

/**
 * Reopens queued jobs in hidden WebViews, one job at a time: each job's page is opened at its
 * resume URL; on `hello` it gets any succeeded, unconfirmed purchase unsolicited, and re-sends its completion, which
 * delivers through `onCompleted`. A job settles when its completion was handled, its page closed or failed to load,
 * or after `timeoutMs`; a job that still needs work is queued again by the next recovery.
 */
export function Snap4IdResume({
  client,
  jobIds,
  onSettled,
  timeoutMs = RESUME_TIMEOUT_MS,
  debuggable,
}: Snap4IdResumeProps) {
  const [queued, setQueued] = useState<string[]>(() => client.resumeQueue.current);
  const [settled, setSettled] = useState<string[]>([]);

  useEffect(() => {
    if (jobIds) return undefined;
    return client.resumeQueue.subscribe(setQueued);
  }, [client, jobIds]);

  // Queue mode: a settled job leaves the queue (and may be queued again later). Prop mode: remembered as settled.
  const active = jobIds ? jobIds.find((jobId) => !settled.includes(jobId)) : queued[0];

  if (!active) return null;
  const settle = (end: ResumeEnd) => {
    if (jobIds) setSettled((current) => (current.includes(active) ? current : [...current, active]));
    client.resumeQueue.settle(active);
    onSettled?.(active, end);
  };
  return (
    <ResumeSession
      key={active}
      client={client}
      jobId={active}
      timeoutMs={timeoutMs}
      debuggable={debuggable === true}
      onEnd={settle}
    />
  );
}

interface ResumeSessionProps {
  client: Snap4IdClient;
  jobId: string;
  timeoutMs: number;
  debuggable?: boolean | undefined;
  onEnd(end: ResumeEnd): void;
}

/** One hidden session for one job; ends exactly once. */
function ResumeSession({ client, jobId, timeoutMs, debuggable, onEnd }: ResumeSessionProps) {
  const ref = useRef<WebViewHandle | null>(null);
  const [opened, setOpened] = useState<{ launch: Launch; session: HostSession }>();
  const ended = useRef(false);
  const endRef = useRef(onEnd);
  useEffect(() => {
    endRef.current = onEnd;
  });
  const end = (reason: ResumeEnd) => {
    if (ended.current) return;
    ended.current = true;
    endRef.current(reason);
  };

  useEffect(() => {
    let cancelled = false;
    let session: HostSession | undefined;
    const stops: (() => void)[] = [];
    const timer = setTimeout(() => end(ResumeEnd.timedOut), timeoutMs);
    stops.push(
      client.events.on('deliveryFinished', (event) => {
        if (event.jobId === jobId) end(ResumeEnd.delivered);
      }),
    );
    void client
      .launch({ jobId, auto: true })
      .then((launch) => {
        if (cancelled) return;
        if (!launch.allowed) {
          client.reportError(
            componentError(ComponentErrorCode.origin_rejected, `origin ${launch.allowedOrigin} is not allowed`, {
              jobId,
            }),
          );
          end(ResumeEnd.loadFailed);
          return;
        }
        // Hidden: no consent (statistics stay off), no done screen choice, no save / share.
        session = client.openSession({
          sender: { send: (message) => ref.current?.injectJavaScript(deliverScript(JSON.stringify(message))) },
          launch,
          props: { capabilities: { save: false, share: false } },
          resumeLeftovers: false,
        });
        stops.push(session.events.on('close', () => end(ResumeEnd.closed)));
        setOpened({ launch, session });
      })
      .catch(() => end(ResumeEnd.loadFailed));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      for (const stop of stops) stop();
      session?.dispose();
    };
    // one session per job (the parent keys this component by job id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!opened) return null;
  return (
    <View style={styles.hidden} pointerEvents="none" testID={`snap4id-resume-${jobId}`}>
      <Snap4IdWebView
        launch={opened.launch}
        session={opened.session}
        webviewRef={ref}
        debuggable={debuggable === true}
        testID={`snap4id-resume-webview-${jobId}`}
        onLoadError={() => end(ResumeEnd.loadFailed)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
