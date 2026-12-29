'use client';
/**
 * `<Snap4ID>`: the npm entry's `open` and `mount` as a React component. It has no logic of its own beyond when to call
 * them. Nothing here reads `window` before an effect or a click, so it renders on a server.
 */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, RefObject } from 'react';
import { mount, open } from '../index';
import type { Display, Handle, Options } from '../index';
import { textsFor } from '../texts';

export interface Snap4IDProps extends Options {
  /** Default `modal`: a button that opens the window. `inline` fills the element. */
  display?: Display;
  /** The text of the button. Default: in the language of `<html lang>`. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * The options of a session. Its functions always call the latest props and keep their identity for the life of the
 * component, so an inline arrow function neither restarts anything nor loses the unfinished job. `theme` and `copy` are
 * read at each opening. `jobId` = the explicit job of the next opening.
 */
function sessionOptions(
  latest: RefObject<Snap4IDProps>,
  jobId: () => string | undefined,
  onJob: (jobId?: string) => void,
): () => Options {
  const unlock: NonNullable<Options['unlock']> = async (request) => latest.current.unlock!(request);
  return () => {
    const { partnerId, unlockUrl, origin, consent } = latest.current;
    const all: Options & { label: string | undefined; owner: object } = {
      partnerId,
      ...(unlockUrl !== undefined && { unlockUrl }),
      ...(latest.current.unlock && { unlock }),
      ...(origin !== undefined && { origin }),
      ...(consent && { consent }),
      get jobId() {
        return jobId()!;
      },
      get theme() {
        return latest.current.theme!;
      },
      get copy() {
        return latest.current.copy!;
      },
      // The two hidden options: the text of the start button after a close, and whose the unfinished job is.
      get label() {
        return latest.current.label;
      },
      owner: latest,
      unlockHeaders: () => latest.current.unlockHeaders?.() ?? {},
      onJobCreated(event) {
        onJob(event.jobId);
        latest.current.onJobCreated?.(event);
      },
      onCompleted: (event) => latest.current.onCompleted?.(event),
      onClose(event) {
        onJob();
        latest.current.onClose?.(event);
      },
      onError: (event) => latest.current.onError?.(event),
    };
    return all;
  };
}

/** The latest props, for what runs after a render. Call it first, so that the effects below already see them. */
function useLatest(props: Snap4IDProps): RefObject<Snap4IDProps> {
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  return latest;
}

function ModalButton(props: Snap4IDProps): ReactElement {
  const latest = useLatest(props);
  const handle = useRef<Handle>(undefined);
  const [options] = useState(() =>
    sessionOptions(
      latest,
      () => latest.current.jobId,
      () => {},
    ),
  );
  const [text, setText] = useState(() => textsFor('').button);
  const statistics = props.consent?.statistics === true;

  useEffect(() => {
    setText(textsFor(document.documentElement.lang).button);
    return () => {
      handle.current?.destroy();
      handle.current = undefined;
    };
  }, []);
  useEffect(() => handle.current?.setConsent({ statistics }), [statistics]);

  return (
    <button
      type="button"
      className={props.className}
      style={props.style}
      onClick={(event) => {
        // Safari doesn't focus a clicked button; the window gives the focus back to the focused element.
        event.currentTarget.focus({ preventScroll: true });
        handle.current = open(options());
      }}
    >
      {props.label || text}
    </button>
  );
}

interface Mounted {
  handle: Handle;
  /** What the mounted session was made with: a change of one of these starts another. */
  setup: string;
  jobId: string | undefined;
}

function InlineArea(props: Snap4IDProps): ReactElement {
  const latest = useLatest(props);
  const element = useRef<HTMLDivElement>(null);
  const mounted = useRef<Mounted>(undefined);
  /** The job the open session was given or has reported. */
  const working = useRef<string>(undefined);
  /** The job it was given, until the portal clears it. */
  const given = useRef<string>(undefined);
  const [options] = useState(() =>
    sessionOptions(
      latest,
      () => given.current,
      (jobId) => (working.current = jobId),
    ),
  );
  const statistics = props.consent?.statistics === true;
  const { partnerId, origin, unlockUrl, jobId } = props;
  const setup = JSON.stringify([partnerId, origin, unlockUrl, !!props.unlock]);

  useEffect(() => {
    const now = mounted.current;
    // A portal that saves the reported job and passes it back must not restart the photo flow in the middle, and one that
    // clears it in `onCompleted` must not take the finished photo away.
    if (now?.setup === setup && (!jobId || jobId === now.jobId || jobId === working.current)) {
      now.jobId = jobId;
      if (!jobId) given.current = undefined;
      return;
    }
    given.current = working.current = jobId;
    mounted.current = undefined;
    now?.handle.destroy();
    mounted.current = { handle: mount(element.current!, options()), setup, jobId };
  }, [setup, jobId]);
  useEffect(
    () => () => {
      mounted.current?.handle.destroy();
      mounted.current = undefined;
    },
    [],
  );
  useEffect(() => mounted.current?.handle.setConsent({ statistics }), [statistics]);

  return <div ref={element} className={props.className} style={props.style} />;
}

export function Snap4ID(props: Snap4IDProps): ReactElement {
  return props.display === 'inline' ? <InlineArea {...props} /> : <ModalButton {...props} />;
}
