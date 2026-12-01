import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { FileJsonStorage } from '../../src/adapters/file-json-storage';
import { CorruptDocumentError } from '../../src/core';
const mockFiles = new Map<string, string>();
let mockDirExists = false;

jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() {
      return mockDirExists;
    }
    create() {
      mockDirExists = true;
    }
    delete() {
      mockDirExists = false;
      mockFiles.clear();
    }
  }
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    create() {
      mockFiles.set(this.uri, '');
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    async write(content: string) {
      mockFiles.set(this.uri, content);
    }
    async text() {
      return mockFiles.get(this.uri) ?? '';
    }
    async move(target: { uri: string }) {
      mockFiles.set(target.uri, mockFiles.get(this.uri) ?? '');
      mockFiles.delete(this.uri);
    }
  }
  return { Directory, File, Paths: { document: { uri: 'doc' } } };
});

beforeEach(() => {
  mockFiles.clear();
  mockDirExists = false;
});

describe('FileJsonStorage', () => {
  it('keeps documents of different namespaces apart', async () => {
    await new FileJsonStorage('alice').write('jobs', 1);
    await new FileJsonStorage('bob').write('jobs', 2);
    expect([...mockFiles.keys()].sort()).toEqual([
      'doc/snap4id/alice/store/jobs.json',
      'doc/snap4id/bob/store/jobs.json',
    ]);
  });

  it('returns null for a missing document', async () => {
    await expect(new FileJsonStorage().read('jobs')).resolves.toBeNull();
  });

  it('round-trips a document and leaves no temp file (temp then move)', async () => {
    const store = new FileJsonStorage();
    await store.write('jobs', { a: 1 });
    await expect(store.read('jobs')).resolves.toEqual({ a: 1 });
    expect([...mockFiles.keys()]).toEqual(['doc/snap4id/default/store/jobs.json']);
  });

  it('keeps the old value if the write fails before the move', async () => {
    const store = new FileJsonStorage();
    await store.write('jobs', { v: 1 });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    await expect(store.write('jobs', circular)).rejects.toThrow();
    await expect(store.read('jobs')).resolves.toEqual({ v: 1 });
  });

  it('clear removes every document', async () => {
    const store = new FileJsonStorage();
    await store.write('a', 1);
    await store.write('b', 2);
    await store.clear();
    await expect(store.read('a')).resolves.toBeNull();
  });

  it('moves a corrupt document aside and reports it, so the reader can start over', async () => {
    mockDirExists = true;
    mockFiles.set('doc/snap4id/default/store/jobs.json', '[{"jobId": "eu-1"');
    const error = await new FileJsonStorage().read('jobs').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CorruptDocumentError);
    expect((error as CorruptDocumentError).preservedAs).toBe('doc/snap4id/default/store/jobs.json.corrupt');
    expect(mockFiles.get('doc/snap4id/default/store/jobs.json.corrupt')).toBe('[{"jobId": "eu-1"');
    await expect(new FileJsonStorage().read('jobs')).resolves.toBeNull();
  });
});
