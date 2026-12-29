/**
 * `POST /webhooks/snap4id`: Snap4ID says a job was paid (`job.paid`). Verify the raw body before anything else; answer
 * `2xx` fast; delivery repeats for 72 h until you do, so remember `event_id`. In `snap4id` payment mode this is how the
 * school reliably gets the photo of a student who paid.
 */
import type { Deps, Reply } from './context';
import type { Headers } from './unlock';

export async function handleWebhook(deps: Deps, headers: Headers, rawBody: Buffer): Promise<Reply> {
  const result = await deps.client.verifyWebhook({ headers, rawBody });
  if (!result.ok) {
    if (result.reason === 'keys_unavailable') return { status: 503, body: { error: 'keys_unavailable' } };
    deps.log('webhook rejected', { reason: result.reason });
    return { status: 401, body: { error: 'unauthorized' } };
  }
  const { event_id: eventId, job_id: jobId, order_code: orderCode, payment } = result.event;
  const duplicate = await deps.state.update((data) => {
    const seen = data.webhooks[eventId];
    if (seen) {
      seen.deliveries += 1;
      return true;
    }
    const receivedAt = new Date().toISOString();
    data.webhooks[eventId] = { eventId, jobId, payment, orderCode, receivedAt, deliveries: 1 };
    (data.jobs[jobId] ??= { files: [] }).orderCode = orderCode;
    delete data.approvals[jobId];
    return false;
  });
  // After the answer, so a slow download doesn't make Snap4ID deliver again.
  if (!duplicate) void deps.syncPhoto(jobId);
  return { status: 200, body: { duplicate } };
}
