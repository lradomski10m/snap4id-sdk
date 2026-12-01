import { describe, expect, it, vi } from 'vitest';
import * as protocol from '../src';
import { isJobId, isUuidV4, JOB_ID_PATTERN, parseJobId, randomUuid, UUID_V4_PATTERN } from '../src';
import { UUID, ZONED } from './helpers';

describe('job ids', () => {
  it('parses a zoned id', () => {
    expect(parseJobId(ZONED)).toEqual({ zone: 'eu', uuid: UUID });
    expect(isJobId(ZONED)).toBe(true);
  });
  it('parses a legacy bare uuid', () => {
    expect(parseJobId(UUID)).toEqual({ zone: null, uuid: UUID });
    expect(isJobId(UUID)).toBe(true);
  });
  it('accepts any uuid version in a job id (job ids are opaque to hosts)', () => {
    expect(isJobId('3f2a9c1e-7b4d-1e8a-0c2f-1a2b3c4d5e6f')).toBe(true);
  });
  it.each([
    '',
    'eu',
    'EU-' + UUID,
    'eur-' + UUID,
    'e-' + UUID,
    UUID.toUpperCase(),
    UUID + 'x',
    ' ' + UUID,
    `eu_${UUID}`,
    `eu-${UUID}\n`,
    '3f2a9c1e7b4d4e8a9c2f1a2b3c4d5e6f',
  ])('rejects %j', (id) => {
    expect(isJobId(id)).toBe(false);
    expect(parseJobId(id)).toBeNull();
  });
  it.each([undefined, null, 42, {}, [UUID]])('isJobId rejects a non-string %j', (value) => {
    expect(isJobId(value)).toBe(false);
  });
  it('exposes the pattern used by the schemas', () => {
    expect(JOB_ID_PATTERN.test(ZONED)).toBe(true);
    expect(JOB_ID_PATTERN.test(ZONED)).toBe(true); // stateless: no global flag
    expect(JOB_ID_PATTERN.flags).toBe('');
  });
});

describe('isUuidV4', () => {
  it('accepts a lower-case v4', () => {
    expect(isUuidV4(UUID)).toBe(true);
    expect(isUuidV4('00000000-0000-4000-b000-000000000000')).toBe(true);
    expect(UUID_V4_PATTERN.test(UUID)).toBe(true);
  });
  it.each([
    ['upper case', UUID.toUpperCase()],
    ['v1', '3f2a9c1e-7b4d-1e8a-9c2f-1a2b3c4d5e6f'],
    ['v7', '3f2a9c1e-7b4d-7e8a-9c2f-1a2b3c4d5e6f'],
    ['bad variant', '3f2a9c1e-7b4d-4e8a-cc2f-1a2b3c4d5e6f'],
    ['zoned job id', ZONED],
    ['no dashes', '3f2a9c1e7b4d4e8a9c2f1a2b3c4d5e6f'],
    ['braces', `{${UUID}}`],
    ['empty', ''],
    ['not a string', 42],
  ])('rejects %s', (_label, value) => {
    expect(isUuidV4(value)).toBe(false);
  });
});

describe('randomUuid', () => {
  it('produces lower-case v4 uuids that are valid job ids and payment refs', () => {
    for (let i = 0; i < 50; i++) {
      const id = randomUuid();
      expect(isUuidV4(id)).toBe(true);
      expect(isJobId(id)).toBe(true);
    }
  });
  it('falls back without crypto.randomUUID', () => {
    vi.stubGlobal('crypto', undefined);
    try {
      for (let i = 0; i < 50; i++) expect(isUuidV4(randomUuid())).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('removed in 1.0', () => {
  it('no longer exports uuidPart', () => {
    expect('uuidPart' in protocol).toBe(false);
  });
});
