/**
 * The bridge log keeps no receipt, store secret, JWS, PEM or signed-URL query string, in what the app's
 * `onBridgeMessage` observer gets or in what is stored; and it is written to the app's storage only on opt-in.
 */
import { describe, expect, it } from '@jest/globals';
import { HostToWeb, ReceiptKind, WebToHost } from '@snap4id-sdk/embed-protocol';
import { BRIDGE_LOG_DOC, type BridgeMessageEntry } from '../../src/core';
import { REDACTED, redactForLog, redactText } from '../../src/core/redact';
import { artifactsFor, purchaseRequestFor, TEST_JOB_ID, TEST_REF, TestHost } from '../../src/testing';

const b64url = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
const JWS = `${b64url({ alg: 'ES256', x5c: ['MIIB'] })}.${b64url({ transactionId: '2000000123', appAccountToken: TEST_REF })}.c2lnbmF0dXJl`;
const PLAY_JSON = JSON.stringify({
  orderId: 'GPA.1234',
  purchaseToken: 'secret-purchase-token',
  obfuscatedProfileId: TEST_REF,
});
const PLAY_SIGNATURE = 'bWFkZS11cC1wbGF5LXNpZ25hdHVyZQ==';
const PEM = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----';
const SIGNED_URL = 'https://storage.googleapis.com/bucket/jobs/photo.jpg?X-Goog-Signature=abcdef&X-Goog-Expires=600';

/** Fails on anything in `text` that must never reach a log. */
function expectNoSecrets(text: string): void {
  expect(text).not.toContain(JWS);
  expect(text).not.toMatch(/eyJ[\w-]*\.[\w-]+\./);
  expect(text).not.toContain('BEGIN PRIVATE KEY');
  expect(text).not.toContain('MIIEvQIBADANBgkqhkiG9w0BAQEFAASC');
  expect(text).not.toContain(PLAY_SIGNATURE);
  expect(text).not.toContain('secret-purchase-token');
  expect(text).not.toContain('GPA.1234');
  expect(text).not.toContain('X-Goog-Signature');
  expect(text).not.toContain('expires=1');
}

describe('redactForLog', () => {
  it('replaces each receipt with its kind and a marker', () => {
    expect(redactForLog({ receipt: { kind: ReceiptKind.appStore, jws: JWS } })).toEqual({
      receipt: { kind: ReceiptKind.appStore, redacted: true },
    });
    expect(
      redactForLog({ receipt: { kind: ReceiptKind.play, originalJson: PLAY_JSON, signature: PLAY_SIGNATURE } }),
    ).toEqual({ receipt: { kind: ReceiptKind.play, redacted: true } });
    expect(redactForLog({ receipt: 'opaque' })).toEqual({ receipt: { redacted: true } });
  });

  it('drops store secrets under any key, at any depth', () => {
    const out = redactForLog({ a: [{ jws: JWS, originalJson: PLAY_JSON, signature: PLAY_SIGNATURE }], token: 't' });
    expect(out).toEqual({ a: [{ jws: REDACTED, originalJson: REDACTED, signature: REDACTED }], token: REDACTED });
  });

  it('cuts query strings and fragments off URLs and keeps origin and path', () => {
    expect(redactForLog({ url: SIGNED_URL })).toEqual({
      url: `https://storage.googleapis.com/bucket/jobs/photo.jpg?${REDACTED}`,
    });
    expect(redactText(`see ${SIGNED_URL} and http://x.test/a#frag`)).toBe(
      `see https://storage.googleapis.com/bucket/jobs/photo.jpg?${REDACTED} and http://x.test/a?${REDACTED}`,
    );
    expect(redactText('https://snap4id.com/embed/p')).toBe('https://snap4id.com/embed/p');
  });

  it('removes JWS and PEM blocks from free text', () => {
    const text = redactText(`verify failed for ${JWS}: key ${PEM} rejected`);
    expectNoSecrets(text);
    expect(text).toContain('verify failed for');
  });

  it('filters JSON text as JSON and drops JSON text it cannot parse', () => {
    const raw = JSON.stringify({
      type: HostToWeb.purchaseResult,
      payload: { receipt: { kind: 'app-store', jws: JWS } },
    });
    const out = redactForLog(raw) as string;
    expectNoSecrets(out);
    expect(JSON.parse(out)).toEqual({
      type: HostToWeb.purchaseResult,
      payload: { receipt: { kind: 'app-store', redacted: true } },
    });
    const truncated = `{"receipt":{"kind":"play","originalJson":${JSON.stringify(PLAY_JSON)},"signature":"${PLAY_SIGNATURE}"`;
    const dropped = redactForLog(truncated) as string;
    expectNoSecrets(dropped);
    expect(dropped).toContain(REDACTED);
  });

  it('keeps what debugging needs: ids, refs, bindings, product, consent, codes, file names', () => {
    const request = purchaseRequestFor(TEST_JOB_ID, TEST_REF);
    expect(redactForLog(request)).toEqual(request);
    const consent = { consent: { statistics: true, marketing: false } };
    expect(redactForLog(consent)).toEqual(consent);
  });
});

describe('the bridge log of a full flow', () => {
  async function run(options: { persistBridgeLog?: boolean } = {}) {
    const observed: BridgeMessageEntry[] = [];
    const host = new TestHost(undefined, undefined, undefined, {
      ...options,
      onBridgeMessage: (entry) => observed.push(entry),
    });
    const page = host.page();
    await page.send(WebToHost.jobCreated, { jobId: TEST_JOB_ID });
    await page.send(WebToHost.purchaseRequest, purchaseRequestFor(TEST_JOB_ID, TEST_REF));
    await page.send(WebToHost.jobCompleted, {
      jobId: TEST_JOB_ID,
      orderCode: 'O',
      artifacts: artifactsFor(TEST_JOB_ID),
    });
    // A malformed message carrying store receipts, and a host message whose receipt is a real store's.
    await page.sendRaw(
      `{"v":1,"type":"${HostToWeb.purchaseResult}","payload":{"jws":"${JWS}","signature":"${PLAY_SIGNATURE}"`,
    );
    await host.core.bridgeLog.append({
      direction: 'out',
      type: HostToWeb.purchaseResult,
      ok: true,
      payload: {
        jobId: TEST_JOB_ID,
        paymentRef: TEST_REF,
        status: 'succeeded',
        receipt: { kind: 'app-store', jws: JWS },
      },
      note: `debug ${PEM} ${SIGNED_URL}`,
    });
    await host.core.bridgeLog.annotate(1, `handler failed: ${JWS}`);
    return { host, observed };
  }

  it('hands the observer and keeps only redacted entries', async () => {
    const { host, observed } = await run();
    const stored = await host.core.bridgeLog.entries();
    const result = stored.find((e) => e.type === HostToWeb.purchaseResult && e.direction === 'out');
    expect(result?.payload).toMatchObject({ paymentRef: TEST_REF, receipt: { kind: 'fake', redacted: true } });
    const completed = stored.find((e) => e.type === WebToHost.jobCompleted);
    expect(JSON.stringify(completed?.payload)).toContain(`/files/${TEST_JOB_ID}/photo.jpg?${REDACTED}`);
    expectNoSecrets(JSON.stringify(stored));
    expectNoSecrets(JSON.stringify(observed));
    // The flow itself still got the real links: the files were downloaded from the signed URLs.
    expect(host.device.files.downloads).toHaveLength(3);
  });

  it('writes nothing about the bridge to the app’s storage by default', async () => {
    const { host } = await run();
    expect(host.device.store.docs.has(BRIDGE_LOG_DOC)).toBe(false);
    expect(await host.restart().core.bridgeLog.entries()).toEqual([]);
  });

  it('persists the redacted log across restarts only when opted in', async () => {
    const { host } = await run({ persistBridgeLog: true });
    const raw = host.device.store.docs.get(BRIDGE_LOG_DOC) ?? '';
    expect(raw).toContain(WebToHost.jobCompleted);
    expectNoSecrets(raw);
    const before = await host.core.bridgeLog.entries();
    expect(await host.restart().core.bridgeLog.entries()).toEqual(before);
  });
});
