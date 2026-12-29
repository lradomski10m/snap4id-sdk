import { describe, expect, expectTypeOf, it } from 'vitest';
import * as entry from '../src/index';
import type { CreateModalView, SessionView, StartSession } from '../src/internal';
import type { Handle, Options, UnlockReply } from '../src/index';

describe('public types', () => {
  it('needs only a partner id', () => {
    expectTypeOf<{ partnerId: string }>().toExtend<Options>();
    expectTypeOf<{ unlockUrl: string }>().not.toExtend<Options>();
  });

  it('has the three unlock answers of the contract', () => {
    expectTypeOf<UnlockReply['status']>().toEqualTypeOf<'unlocked' | 'pending' | 'denied'>();
  });

  it('gives every session a handle and every view a frame window', () => {
    expectTypeOf<ReturnType<StartSession>>().toEqualTypeOf<Handle>();
    expectTypeOf<ReturnType<ReturnType<CreateModalView>>>().toEqualTypeOf<SessionView>();
  });

  it('imports without side effects', () => {
    expect(Object.keys(globalThis).filter((key) => /snap4id/i.test(key))).toEqual([]);
    expect(entry).toBeDefined();
  });
});
