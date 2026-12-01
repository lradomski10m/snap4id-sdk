import { describe, expect, it } from 'vitest';
import { VerificationRequestSchema } from '../src/index';

const base = {
  partner_id: 'demo-autoszkola',
  job_id: 'eu-0b6f1c2e-1d2a-4c3b-9a8b-7c6d5e4f3a2b',
  payment_ref: '3f0c1a2b-4c5d-4e6f-8a9b-0c1d2e3f4a5b',
  receipt: {
    kind: 'fake',
    testOnly: true,
    transactionId: 't-1',
    productId: 'pl.snap4id.demo.photo',
    accountToken: '3f0c1a2b-4c5d-4e6f-8a9b-0c1d2e3f4a5b',
    purchasedAt: '2026-11-24T10:00:00Z',
  },
};

describe('VerificationRequestSchema', () => {
  it('accepts a request with and without a host price, ignoring unknown top-level fields', () => {
    expect(VerificationRequestSchema.parse(base)).toEqual(base);
    const priced = { ...base, price: { amount_minor: 1999, currency: 'PLN' } };
    expect(VerificationRequestSchema.parse(priced)).toEqual(priced);
    expect(VerificationRequestSchema.parse({ ...base, later_field: 1 })).toEqual(base);
  });

  it('accepts a bare-UUID legacy job id', () => {
    expect(
      VerificationRequestSchema.safeParse({ ...base, job_id: '0b6f1c2e-1d2a-4c3b-9a8b-7c6d5e4f3a2b' }).success,
    ).toBe(true);
  });

  it.each([
    ['partner_id', 'Demo'],
    ['partner_id', '../x'],
    ['job_id', 'EU-0B6F1C2E-1D2A-4C3B-9A8B-7C6D5E4F3A2B'],
    ['job_id', 'job-1'],
    ['payment_ref', '3F0C1A2B-4C5D-4E6F-8A9B-0C1D2E3F4A5B'],
    ['payment_ref', '3f0c1a2b-4c5d-1e6f-8a9b-0c1d2e3f4a5b'],
    ['receipt', { kind: 'other' }],
    ['receipt', { kind: 'app-store', jws: 'not a jws' }],
    ['price', { amount_minor: 19.99, currency: 'PLN' }],
    ['price', { amount_minor: 1999, currency: 'pln' }],
  ])('refuses %s = %j', (field, value) => {
    expect(VerificationRequestSchema.safeParse({ ...base, [field]: value }).success).toBe(false);
  });

  it('refuses a missing required field', () => {
    for (const field of ['partner_id', 'job_id', 'payment_ref', 'receipt']) {
      const { [field as keyof typeof base]: _dropped, ...rest } = base;
      expect(VerificationRequestSchema.safeParse(rest).success, field).toBe(false);
    }
  });
});
