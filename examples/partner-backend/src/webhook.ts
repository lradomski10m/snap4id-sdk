/**
 * `POST /webhooks/snap4id`: Snap4ID tells you a job was paid (`job.paid`).
 *
 * Rules a receiver must follow (they are the part frameworks get wrong):
 * - verify the RAW body bytes before parsing anything (`client.verifyWebhook`);
 * - answer `2xx` fast; delivery is at-least-once with retries for 72 h, so dedupe on `event_id`;
 * - never answer `410` unless you want Snap4ID to stop delivering to this URL for good.
 */
import type { Deps, Reply } from './context';
import { copyJobFiles } from './files';

export async function handleWebhook(
  deps: Deps,
  headers: Record<string, string | string[] | undefined>,
  rawBody: Buffer,
): Promise<Reply> {
  const result = await deps.client.verifyWebhook({ headers, rawBody });
  if (!result.ok) {
    if (result.reason === 'keys_unavailable') return { status: 503, body: { error: 'keys_unavailable' } };
    deps.log('warn', 'webhook rejected', { reason: result.reason });
    return { status: 401, body: { error: 'unauthorized', reason: result.reason } };
  }
  const { event_id: eventId, job_id: jobId, order_code: orderCode } = result.event;
  const ids = { jobId };

  if (deps.state.data.events[eventId]) return { status: 200, body: { eventId, duplicate: true }, ...ids };
  // Record before answering: a crash after the answer loses nothing, recovery copies the files.
  await deps.state.update((data) => {
    const updatedAt = deps.now().toISOString();
    data.events[eventId] = { jobId, receivedAt: updatedAt };
    data.jobs[jobId] = { jobId, state: 'paid_pending_files', files: [], updatedAt, ...data.jobs[jobId], orderCode };
  });
  // Copy after the answer, so a slow download does not make Snap4ID retry.
  deps.background.track(copyJobFiles(deps, jobId));
  return { status: 200, body: { eventId, duplicate: false }, ...ids };
}
