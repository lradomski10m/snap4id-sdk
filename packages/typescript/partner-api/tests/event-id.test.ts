/**
 * The `job.paid` event id and body reproduce the services' webhook vectors
 * (`contracts/partner-webhook-vectors.json`, a verbatim copy) byte for byte.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JOB_PAID_EVENT_NAMESPACE, jobPaidEventId, serializeJobPaidEvent, uuidV5 } from '../src/event-id';
import { serializeJobPaidEvent as contractSerialize } from '../src/contract';
import type { JobPaidEventFields } from '../src/event-id';

interface WebhookVectors {
  event_id: { namespace: string; cases: { job_id: string; event_id: string }[] };
  bodies: { name: string; input: JobPaidEventFields; body: string; body_sha256: string }[];
}

const vectors = JSON.parse(
  readFileSync(new URL('../../../../contracts/partner-webhook-vectors.json', import.meta.url), 'utf8'),
) as WebhookVectors;

/** RFC 4122 Appendix C `NameSpace_URL`. */
const NAMESPACE_URL = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';

describe('JOB_PAID_EVENT_NAMESPACE', () => {
  it("equals the vectors' namespace", () => {
    expect(JOB_PAID_EVENT_NAMESPACE).toBe(vectors.event_id.namespace);
  });

  it('is uuidv5("urn:snap4id:partner-webhook:job.paid", NAMESPACE_URL), as the vectors derive it', () => {
    expect(uuidV5('urn:snap4id:partner-webhook:job.paid', NAMESPACE_URL)).toBe(JOB_PAID_EVENT_NAMESPACE);
  });
});

describe('uuidV5', () => {
  it('reproduces the RFC 4122 / Python uuid5 reference value for NAMESPACE_DNS "python.org"', () => {
    expect(uuidV5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('886313e1-3b8a-5372-9b90-0c9aee199e5d');
  });

  it('refuses a namespace that is not a UUID', () => {
    expect(() => uuidV5('x', 'not-a-uuid')).toThrow(TypeError);
  });
});

describe('jobPaidEventId', () => {
  it('has vectors to replay', () => {
    expect(vectors.event_id.cases.length).toBeGreaterThan(0);
  });

  it.each(vectors.event_id.cases)('$job_id → $event_id', ({ job_id, event_id }) => {
    expect(jobPaidEventId(job_id)).toBe(event_id);
  });

  it('is a lower-case version 5, RFC 4122 variant UUID', () => {
    for (const { job_id } of vectors.event_id.cases) {
      expect(jobPaidEventId(job_id)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });

  it('takes the job id verbatim (case is not normalised)', () => {
    const jobId = vectors.event_id.cases[0]!.job_id;
    expect(jobPaidEventId(jobId.toUpperCase())).not.toBe(jobPaidEventId(jobId));
  });
});

describe('serializeJobPaidEvent', () => {
  it('has vectors to replay', () => {
    expect(vectors.bodies.length).toBeGreaterThan(0);
  });

  it.each(vectors.bodies)('reproduces body "$name" byte for byte', ({ input, body, body_sha256 }) => {
    const serialized = serializeJobPaidEvent(input);
    expect(serialized).toBe(body);
    expect(createHash('sha256').update(serialized, 'utf8').digest('hex')).toBe(body_sha256);
  });

  it('keeps the contract key order whatever order the fields come in', () => {
    const { input, body } = vectors.bodies[0]!;
    const reordered = {
      paid_at: input.paid_at,
      order_code: input.order_code,
      payment_ref: input.payment_ref,
      job_id: input.job_id,
    };
    expect(serializeJobPaidEvent(reordered)).toBe(body);
  });

  it('drops fields outside the contract', () => {
    const { input, body } = vectors.bodies[0]!;
    expect(serializeJobPaidEvent({ ...input, extra: 'x' } as JobPaidEventFields)).toBe(body);
  });

  it('refuses fields that would make an invalid event', () => {
    const { input } = vectors.bodies[0]!;
    expect(() => serializeJobPaidEvent({ ...input, order_code: 'lower' })).toThrow(TypeError);
    expect(() => serializeJobPaidEvent({ ...input, paid_at: '2026-11-24T10:15:30Z' })).toThrow(TypeError);
  });

  it('is the one exported from ./contract', () => {
    expect(contractSerialize).toBe(serializeJobPaidEvent);
  });
});
