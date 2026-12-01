import { describe, expect, it } from '@jest/globals';
import { JsonDoc } from '../../src/core/json-doc';
import { CorruptDocumentError } from '../../src/core';
import { MemoryJsonStore } from '../../src/testing';

describe('JsonDoc reads', () => {
  it('does not cache a failed read: the next get reads the store again', async () => {
    const store = new MemoryJsonStore();
    await store.write('doc', { n: 1 });
    let failures = 1;
    const read = store.read.bind(store);
    store.read = async <T>(name: string) => {
      if (failures-- > 0) throw new Error('io error');
      return read<T>(name);
    };
    const doc = new JsonDoc<{ n: number }>(store, 'doc', () => ({ n: 0 }));
    await expect(doc.get()).rejects.toThrow('io error');
    await expect(doc.get()).resolves.toEqual({ n: 1 });
  });

  it('starts a corrupt document over from initial() and keeps the bad content aside', async () => {
    const store = new MemoryJsonStore();
    store.docs.set('doc', '{"n": 1, trunc');
    const doc = new JsonDoc<{ n: number }>(store, 'doc', () => ({ n: 0 }));
    await expect(doc.get()).resolves.toEqual({ n: 0 });
    expect(doc.recoveredFrom).toBeInstanceOf(CorruptDocumentError);
    expect(doc.recoveredFrom?.preservedAs).toBe('doc.corrupt');
    expect(store.docs.get('doc.corrupt')).toBe('{"n": 1, trunc');

    await doc.update(({ n }) => ({ n: n + 1 }));
    expect(await store.read('doc')).toEqual({ n: 1 });
  });
});
