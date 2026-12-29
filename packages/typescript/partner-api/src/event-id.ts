/**
 * The `job.paid` event id and body. The event id is a UUID v5 (RFC 4122 §4.3,
 * SHA-1 via `node:crypto`) of the job id under {@link JOB_PAID_EVENT_NAMESPACE}: one constant per job, so a receiver
 * dedupes retried deliveries on it. Both are replayed against the services' webhook vectors
 * (`contracts/partner-webhook-vectors.json`, `tests/event-id.test.ts`).
 */
import { createHash } from 'node:crypto';
import { JOB_PAID_EVENT } from '@snap4id-sdk/embed-protocol/node';
import { validateJobPaidEvent } from './schemas';
import type { JobPaidEvent, JobPaidPayment } from './types';

/** `uuidv5("urn:snap4id:partner-webhook:job.paid", NAMESPACE_URL)`; the vectors' `event_id.namespace`. */
export const JOB_PAID_EVENT_NAMESPACE = '8e688780-688c-5f40-a3fe-c0b654b9f8f7' as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** UUID v5 (RFC 4122 §4.3) of `name`'s UTF-8 bytes under `namespace`, lower case. */
export function uuidV5(name: string, namespace: string): string {
  if (!UUID_RE.test(namespace)) throw new TypeError(`uuidV5: namespace is not a UUID: ${namespace}`);
  const hash = createHash('sha1')
    .update(Buffer.from(namespace.replace(/-/g, ''), 'hex'))
    .update(Buffer.from(name, 'utf8'))
    .digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The `event_id` of a job's `job.paid` event: UUID v5 of the job id (its UTF-8 bytes, verbatim), lower case. */
export function jobPaidEventId(jobId: string): string {
  return uuidV5(jobId, JOB_PAID_EVENT_NAMESPACE);
}

/** The fields a sender provides; `event_id` and `type` are derived. */
export type JobPaidEventFields = Pick<JobPaidEvent, 'job_id' | 'order_code' | 'paid_at'> & JobPaidPayment;

/**
 * The `job.paid` body a sender signs: compact JSON with the keys in the contract's order (`event_id`, `type`,
 * `job_id`, `order_code`, `paid_at`, `payment`, `payment_ref`). Serialise once and send the same bytes on every attempt.
 * Throws `TypeError` when the resulting event is not a valid `JobPaidEvent` (so a stand-in never sends one).
 */
export function serializeJobPaidEvent(fields: JobPaidEventFields): string {
  const event = {
    event_id: jobPaidEventId(fields.job_id),
    type: JOB_PAID_EVENT,
    job_id: fields.job_id,
    order_code: fields.order_code,
    paid_at: fields.paid_at,
    payment: fields.payment,
    payment_ref: fields.payment_ref,
  };
  const valid = validateJobPaidEvent(event);
  if (!valid.ok) {
    const detail = valid.errors.map((e) => `${e.instancePath || '/'} ${e.message ?? e.keyword}`).join('; ');
    throw new TypeError(`serializeJobPaidEvent: not a valid job.paid event (${detail})`);
  }
  return JSON.stringify(event);
}
