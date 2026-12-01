/** The public entry: the client and errors, and the raw-signing re-exports are the `/node` functions. */
import { describe, expect, it } from 'vitest';
import * as node from '@snap4id-sdk/embed-protocol/node';
import * as api from '../src';

describe('public exports', () => {
  it('re-exports the signing functions themselves', () => {
    expect(api.signRequest).toBe(node.signRequest);
    expect(api.canonicalPartnerRequest).toBe(node.canonicalPartnerRequest);
    expect(api.PartnerHeaders).toBe(node.PartnerHeaders);
  });

  it('exports the client factory and the error surface', () => {
    expect(typeof api.createPartnerClient).toBe('function');
    expect(typeof api.isPartnerApiError).toBe('function');
    expect(api.NotFoundError.prototype).toBeInstanceOf(api.PartnerApiError);
    expect(api.ErrorCode.unauthorized).toBe('unauthorized');
  });
});
