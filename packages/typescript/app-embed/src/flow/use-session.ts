import { useEffect, useRef, useState, type RefObject } from 'react';
import { deliverScript } from '@snap4id-sdk/embed-protocol';
import type { Snap4IdClient } from '../core/client';
import type { FlowProps } from '../core/config';
import { componentError, ComponentErrorCode } from '../core/errors';
import type { Launch } from '../core/launch';
import type { HostSession, SessionState } from '../core/session';
import type { WebViewHandle } from './webview';

export interface SessionHandle {
  ref: RefObject<WebViewHandle | null>;
  /** Set once the launch is resolved and allowed. */
  launch?: Launch;
  session?: HostSession;
  state: SessionState;
  /** The origin policy refused the launch (`origin_rejected` was reported): nothing is loaded. */
  rejected: boolean;
  /** Resolving the launch failed (e.g. storage unreadable). */
  launchError?: string;
}

export interface UseSessionOptions {
  client: Snap4IdClient;
  /** Resume this job; omitted = a new job. */
  jobId?: string;
  /** The fake page's `?auto=1` (test host automation). */
  auto?: boolean;
  /** The flow's per-session props at mount; later consent changes go through `session.notifyConsent`. */
  props: FlowProps;
  supported?: { save: boolean; share: boolean };
  /** The launch was refused by the origin policy. */
  onRejected?(launch: Launch): void;
}

/**
 * One bridge session for one WebView: resolves the launch (new job or resume, on the job's own origin), checks the
 * origin policy (a refused launch is reported as `origin_rejected` and never loaded), opens the session with a sender
 * that evaluates `deliverScript` in the page, mirrors its state and disposes it on unmount. One session per mount.
 */
export function useSnap4IdSession(options: UseSessionOptions): SessionHandle {
  const ref = useRef<WebViewHandle | null>(null);
  const [opened, setOpened] = useState<{ launch: Launch; session: HostSession }>();
  const [state, setState] = useState<SessionState>({ canGoBack: false });
  const [rejected, setRejected] = useState(false);
  const [launchError, setLaunchError] = useState<string>();
  const initial = useRef(options);

  useEffect(() => {
    const { client, jobId, auto, props, supported, onRejected } = initial.current;
    let cancelled = false;
    let session: HostSession | undefined;
    let stop: (() => void) | undefined;
    void client
      .launch({ ...(jobId ? { jobId } : {}), ...(auto ? { auto } : {}) })
      .then((launch) => {
        if (cancelled) return;
        if (!launch.allowed) {
          client.reportError(
            componentError(
              ComponentErrorCode.origin_rejected,
              `origin ${launch.allowedOrigin} is not allowed in this build`,
              jobId ? { jobId } : {},
            ),
          );
          setRejected(true);
          onRejected?.(launch);
          return;
        }
        session = client.openSession({
          sender: { send: (message) => ref.current?.injectJavaScript(deliverScript(JSON.stringify(message))) },
          launch,
          props,
          ...(supported ? { supported } : {}),
        });
        stop = session.events.on('state', setState);
        setOpened({ launch, session });
      })
      .catch((error: unknown) => {
        if (!cancelled) setLaunchError(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
      stop?.();
      session?.dispose();
    };
  }, []);

  return { ref, ...(opened ?? {}), state, rejected, ...(launchError ? { launchError } : {}) };
}
