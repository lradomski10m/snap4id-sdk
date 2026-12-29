/**
 * The unlock samples and website values of the services' `embed-contract.json` (a verbatim copy) against this package:
 * what the server accepts and refuses, the client accepts and refuses, and the `job.paid` body has the same keys.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { partnerApiDocument, validateRequest } from '../src/contract';
import { serializeJobPaidEvent } from '../src/event-id';

interface Sample {
  name: string;
  body: unknown;
}
interface EmbedContract {
  partner_unlock: { request_samples: Sample[]; invalid_request_samples: Sample[] };
  web_embed: { transaction_id_pattern: string; job_paid: { body_keys: string[] } };
}

const contract = JSON.parse(
  readFileSync(new URL('../../../../contracts/embed-contract.json', import.meta.url), 'utf8'),
) as EmbedContract;
const { request_samples: valid, invalid_request_samples: invalid } = contract.partner_unlock;

describe('embed contract: unlock samples', () => {
  it('has website samples to replay', () => {
    expect(valid.some(({ name }) => name.startsWith('web-'))).toBe(true);
    expect(invalid.some(({ name }) => name.startsWith('web-'))).toBe(true);
  });

  it.each(valid)('accepts $name', ({ body }) => {
    expect(validateRequest('unlockJob', body)).toEqual({ ok: true });
  });

  it.each(invalid)('refuses $name', ({ body }) => {
    expect(validateRequest('unlockJob', body).ok).toBe(false);
  });
});

describe('embed contract: website values', () => {
  it('has the grant id rule of the OpenAPI document', () => {
    const web = partnerApiDocument.components.schemas.UnlockRequest.anyOf[1];
    expect(web.properties.transaction_id.pattern).toBe(contract.web_embed.transaction_id_pattern);
  });

  it('writes the job.paid keys in the contract order', () => {
    const body = serializeJobPaidEvent({
      job_id: 'eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42',
      order_code: '7SNSNA',
      paid_at: '2026-11-24T10:15:30.123Z',
      payment: 'snap4id',
      payment_ref: null,
    });
    expect(Object.keys(JSON.parse(body) as object)).toEqual(contract.web_embed.job_paid.body_keys);
  });
});
