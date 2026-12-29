import { describe, expect, it } from 'vitest';
import { FrameSchemas } from '../scripts/export-schema';
import {
  connectFrame,
  ErrorCodes,
  FrameType,
  parseFrame,
  readyFrame,
  refusedFrame,
  RefusedReason,
  ScriptErrorCode,
  ScriptErrorCodes,
} from '../src';

const matchesSchema = (type: FrameType, value: unknown): boolean => FrameSchemas[type].safeParse(value).success;

describe('frames', () => {
  const frames = [readyFrame(), connectFrame(), ...Object.values(RefusedReason).map(refusedFrame)];

  it('read what they build, and match their schemas', () => {
    for (const frame of frames) {
      expect(parseFrame(structuredClone(frame))).toEqual(frame);
      expect(matchesSchema(frame.snap4id, frame)).toBe(true);
    }
    expect(readyFrame()).toEqual({ snap4id: 'ready', v: 1 });
  });

  it('drop unknown keys, so a later version may add some', () => {
    expect(parseFrame({ snap4id: 'connect', v: 1, extra: true })).toEqual({ snap4id: 'connect', v: 1 });
    expect(matchesSchema(FrameType.connect, { snap4id: 'connect', v: 1, extra: true })).toBe(true);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'ready'],
    ['the frame as JSON text', JSON.stringify(readyFrame())],
    ['a number', 1],
    ['an array', ['ready', 1]],
    ['somebody else', { type: 'webpackOk' }],
    ['no version', { snap4id: 'ready' }],
    ['another version', { snap4id: 'ready', v: 2 }],
    ['a version as text', { snap4id: 'ready', v: '1' }],
    ['an unknown frame', { snap4id: 'hello', v: 1 }],
    ['an inherited name', { snap4id: 'toString', v: 1 }],
    ['a refusal without a reason', { snap4id: 'refused', v: 1 }],
    ['a refusal with an unknown reason', { snap4id: 'refused', v: 1, reason: 'because' }],
    ['a refusal with an inherited name', { snap4id: 'refused', v: 1, reason: 'constructor' }],
  ])('ignore %s', (_name, data) => {
    expect(parseFrame(data)).toBeNull();
    for (const type of Object.values(FrameType)) expect(matchesSchema(type, data)).toBe(false);
  });

  it('never throw on a hostile object', () => {
    const hostile = {
      get snap4id(): string {
        throw new Error('no');
      },
    };
    expect(parseFrame(hostile)).toBeNull();
  });
});

describe('script error codes', () => {
  it('are fatal, and cover every refusal', () => {
    expect(Object.keys(ScriptErrorCodes).sort()).toEqual(
      [
        'embed_unavailable',
        'load_timeout',
        'origin_not_allowed',
        'unlock_not_configured',
        'verification_failed',
      ].sort(),
    );
    for (const info of Object.values(ScriptErrorCodes)) expect(info.fatal).toBe(true);
    for (const reason of Object.values(RefusedReason)) expect(ScriptErrorCode).toHaveProperty(reason, reason);
  });
  it('agree with a bridge code of the same name', () => {
    for (const [code, info] of Object.entries(ScriptErrorCodes)) {
      const bridge = (ErrorCodes as Record<string, { fatal: boolean }>)[code];
      if (bridge) expect(bridge.fatal, code).toBe(info.fatal);
    }
  });
});
