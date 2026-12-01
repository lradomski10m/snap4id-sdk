import { afterEach, describe, expect, it } from 'vitest';
import {
  PAYMENT_REF,
  apiErrors,
  eventBody,
  fakePartnerClient,
  fileServer,
  paidJob,
  partnerConfig,
  playKeys,
  playReceipt,
  postWebhook,
  purchaseBody,
  signedDelivery,
  staticVerifier,
  startBackend,
  webhookKey,
  type Backend,
} from './helpers';

let backend: Backend | undefined;
let server: Awaited<ReturnType<typeof fileServer>> | undefined;
afterEach(async () => {
  await backend?.stop();
  await server?.close();
});

describe('logs', () => {
  it('hold no receipt fields, signatures, keys or URL query strings', async () => {
    const play = playKeys();
    const key = webhookKey();
    server = await fileServer({ 'a.jpg': 'AAA' }, ['a.jpg']);
    const client = fakePartnerClient(staticVerifier(key));
    client.jobAnswers = [paidJob({ 'a.jpg': 'AAA' }, server.url)];
    backend = await startBackend({ client, partnerConfig: partnerConfig(play) });

    const receipt = playReceipt(play);
    await backend.post('/purchases', purchaseBody({ receipt }));
    client.unlockAnswers = [apiErrors.alreadyPaid()];
    await backend.post(
      '/purchases',
      purchaseBody({
        jobId: 'eu-2b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b',
        receipt: playReceipt(play, '99999999-2222-4333-8444-555555555555'),
      }),
    );
    await backend.post('/purchases', purchaseBody({ receipt: { kind: 'fake', testOnly: true } }));
    const body = eventBody();
    await postWebhook(backend, body, signedDelivery(body, key));
    await postWebhook(backend, body, { ...signedDelivery(body, key), 'x-signature': 'AAAA' });
    await backend.deps.background.idle();

    const text = backend.logs.join('\n');
    expect(backend.logs.length).toBeGreaterThan(4);
    for (const secret of [
      receipt.signature,
      'token-abc-secret-value',
      'obfuscatedProfileId',
      'originalJson',
      'BEGIN PRIVATE KEY',
      'BEGIN PUBLIC KEY',
      key.privateKeyPem,
      'secret-query-value',
      '?sig=',
      'x-signature',
    ]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toContain(PAYMENT_REF);
    expect(text).not.toMatch(/eyJ[\w-]+\.[\w-]+\./);
  });
});
