/**
 * The three frames that come before `hello` when the page is in an iframe: the page cannot name the portal's origin
 * before it hears from it. Plain objects with a `snap4id` key and no data; everything from `hello` on is an envelope,
 * sent as a JSON string. Anything else that arrives in a window's `message` event is somebody else's and is ignored.
 */
export const FRAME_VERSION = 1 as const;

export const FrameType = { ready: 'ready', connect: 'connect', refused: 'refused' } as const;
export type FrameType = (typeof FrameType)[keyof typeof FrameType];

/** Why the page stays closed for this load. */
export const RefusedReason = {
  origin_not_allowed: 'origin_not_allowed',
  embed_unavailable: 'embed_unavailable',
  verification_failed: 'verification_failed',
} as const;
export type RefusedReason = (typeof RefusedReason)[keyof typeof RefusedReason];

/** Page → parent, target `*`: the page listens. */
export interface ReadyFrame {
  snap4id: typeof FrameType.ready;
  v: typeof FRAME_VERSION;
}
/** Script → iframe, target the Snap4ID origin: the answer to every `ready`. Its `event.origin` is what the gate checks. */
export interface ConnectFrame {
  snap4id: typeof FrameType.connect;
  v: typeof FRAME_VERSION;
}
/** Page → the connected origin: the page shows an error screen and nothing else. */
export interface RefusedFrame {
  snap4id: typeof FrameType.refused;
  v: typeof FRAME_VERSION;
  reason: RefusedReason;
}
export type Frame = ReadyFrame | ConnectFrame | RefusedFrame;

export const readyFrame = (): ReadyFrame => ({ snap4id: FrameType.ready, v: FRAME_VERSION });
export const connectFrame = (): ConnectFrame => ({ snap4id: FrameType.connect, v: FRAME_VERSION });
export const refusedFrame = (reason: RefusedReason): RefusedFrame => ({
  snap4id: FrameType.refused,
  v: FRAME_VERSION,
  reason,
});

export function isRefusedReason(value: unknown): value is RefusedReason {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RefusedReason, value);
}

/** The frame in a `message` event's data, without unknown keys; null for anything else. Never throws. */
export function parseFrame(data: unknown): Frame | null {
  try {
    if (typeof data !== 'object' || data === null) return null;
    const { snap4id, v, reason } = data as Record<string, unknown>;
    if (v !== FRAME_VERSION) return null;
    if (snap4id === FrameType.ready) return readyFrame();
    if (snap4id === FrameType.connect) return connectFrame();
    if (snap4id === FrameType.refused && isRefusedReason(reason)) return refusedFrame(reason);
    return null;
  } catch {
    return null;
  }
}
