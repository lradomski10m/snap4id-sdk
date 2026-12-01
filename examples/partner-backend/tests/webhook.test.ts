import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  JOB_ID,
  eventBody,
  fakePartnerClient,
  fileServer,
  jobPaidEventId,
  paidJob,
  postWebhook,
  signedDelivery,
  staticVerifier,
  startBackend,
  webhookKey,
  type Backend,
} from './helpers';

const key = webhookKey();
let backend: Backend | undefined;
let files: Awaited<ReturnType<typeof fileServer>> | undefined;
afterEach(async () => {
  await backend?.stop();
  await files?.close();
  backend = undefined;
  files = undefined;
});

async function setup(
  contents: Record<string, string> = { 'snap4id-ABC123-main.jpg': 'JPEG-BYTES' },
  fail: string[] = [],
) {
  files = await fileServer(contents, fail);
  const client = fakePartnerClient(staticVerifier(key));
  client.jobAnswers = [paidJob(contents, files.url)];
  backend = await startBackend({ client });
  return { client, backend };
}

describe('POST /webhooks/snap4id', () => {
  it('records a new event, answers 200 and copies the files after the answer', async () => {
    const { client, backend } = await setup();
    const body = eventBody();
    const answer = await postWebhook(backend, body, signedDelivery(body, key));
    expect(answer).toEqual({ status: 200, body: { eventId: jobPaidEventId(JOB_ID), duplicate: false } });
    await backend.deps.background.idle();
    expect(client.getJobCalls).toEqual([JOB_ID]);
    expect(readFileSync(join(backend.dir, 'files', JOB_ID, 'snap4id-ABC123-main.jpg'), 'utf8')).toBe('JPEG-BYTES');
    expect(backend.state.data.jobs[JOB_ID]).toMatchObject({
      state: 'files_copied',
      files: ['snap4id-ABC123-main.jpg'],
    });
    expect(backend.state.data.events[jobPaidEventId(JOB_ID)]).toBeDefined();
  });

  it('acknowledges the same event again without processing it', async () => {
    const { client, backend } = await setup();
    const body = eventBody();
    await postWebhook(backend, body, signedDelivery(body, key));
    await backend.deps.background.idle();
    for (let i = 0; i < 3; i += 1) {
      const again = await postWebhook(backend, body, signedDelivery(body, key));
      expect(again).toEqual({ status: 200, body: { eventId: jobPaidEventId(JOB_ID), duplicate: true } });
    }
    await backend.deps.background.idle();
    expect(client.getJobCalls).toHaveLength(1);
    expect(files!.requests).toHaveLength(1);
  });

  it('answers 401 (never 410) for every kind of bad delivery and records nothing', async () => {
    const { backend } = await setup();
    const body = eventBody();
    const good = signedDelivery(body, key);
    const other = webhookKey('webhook-other-1');
    const cases: [string, string, Record<string, string>][] = [
      ['bad signature', body, { ...good, 'x-signature': signedDelivery(body, other)['x-signature']! }],
      ['unknown key', body, signedDelivery(body, other)],
      ['stale timestamp', body, signedDelivery(body, key, Date.now() - 3_600_000)],
      ['tampered body', body.replace('ABC123', 'ZZZ999'), good],
      ['missing headers', body, {}],
    ];
    for (const [, payload, headers] of cases) {
      const answer = await postWebhook(backend, payload, headers);
      expect(answer.status).toBe(401);
      expect(answer.body).toMatchObject({ error: 'unauthorized' });
    }
    const invalidBody = '{"event_id":"x"}';
    const invalid = await postWebhook(backend, invalidBody, signedDelivery(invalidBody, key));
    expect(invalid.status).toBe(401);
    expect(invalid.body).toEqual({ error: 'unauthorized', reason: 'invalid_body' });
    expect(backend.state.data.events).toEqual({});
    expect(backend.state.data.jobs).toEqual({});
  });

  it('answers 503 when the webhook keys are unavailable', async () => {
    const client = fakePartnerClient({ verifyWebhook: async () => ({ ok: false, reason: 'keys_unavailable' }) });
    backend = await startBackend({ client });
    const body = eventBody();
    expect(await postWebhook(backend, body, signedDelivery(body, key))).toEqual({
      status: 503,
      body: { error: 'keys_unavailable' },
    });
  });

  it('still answers 200 when the copy fails, and keeps the job for recovery', async () => {
    const { backend } = await setup({ 'snap4id-ABC123-main.jpg': 'X' }, ['snap4id-ABC123-main.jpg']);
    const body = eventBody();
    expect((await postWebhook(backend, body, signedDelivery(body, key))).status).toBe(200);
    await backend.deps.background.idle();
    expect(backend.state.data.jobs[JOB_ID]).toMatchObject({ state: 'paid_pending_files' });
    expect(existsSync(join(backend.dir, 'files', JOB_ID, 'snap4id-ABC123-main.jpg'))).toBe(false);
    expect(existsSync(join(backend.dir, 'files', JOB_ID, 'snap4id-ABC123-main.jpg.part'))).toBe(false);
  });
});
