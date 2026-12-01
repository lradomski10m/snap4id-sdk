/**
 * Every handler case runs with a capturing logger; no captured line may contain
 * a receipt (JWS or any of its segments, Play `originalJson`), a signature, the verifier PEM, a Play public key or the
 * App Check token, under any field name. Each request has one `request.answered` / `receipt.*` line with the decision
 * fields, and `verifyAndUnlock`'s decision line carries the request's identifiers.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { REDACTED, redactFields, scopedLogger } from '../../src/index';
import { captureLogger, getFixtures, HANDLER_CASES, harness, type Fixtures, type LogEntry } from './cases';

let fx: Fixtures;
beforeAll(async () => {
  fx = await getFixtures();
});

const text = (entry: LogEntry) => JSON.stringify(entry);

function assertClean(entries: readonly LogEntry[], secrets: readonly string[], label: string) {
  for (const entry of entries) {
    const line = text(entry);
    for (const secret of secrets) {
      expect(line.includes(secret), `${label}: log line leaks a secret: ${line.slice(0, 200)}`).toBe(false);
    }
    const secretNames = Object.keys(entry.fields).filter((name) =>
      /^(receipt|jws|original_?json|signature|.*pem|.*token|x-firebase-appcheck|authorization)$/i.test(name),
    );
    expect(secretNames, label).toEqual([]);
  }
}

describe('logging of every handler case', () => {
  for (const testCase of HANDLER_CASES) {
    it(testCase.name, async () => {
      const h = await harness({
        ...testCase.options,
        logContext: (request) => ({ trace_context: request.headers['x-cloud-trace-context'] }),
      });
      const requests = testCase.requests(fx).map((request) => ({
        ...request,
        headers: { ...request.headers, 'X-Cloud-Trace-Context': '105445aa7843bc8bf206b12000100000/1;o=1' },
      }));
      for (const request of requests) await h.handle(request);
      const entries = h.logger.entries;

      assertClean(entries, fx.secrets.all, testCase.name);

      // One answer line per request, with the decision fields.
      const answers = entries.filter((entry) =>
        ['request.answered', 'receipt.verified', 'receipt.refused'].includes(String(entry.fields.event)),
      );
      expect(answers).toHaveLength(requests.length);
      const last = answers.at(-1)!;
      expect(last.fields).toMatchObject({
        request_id: `req-${requests.length}`,
        status: testCase.expect.status,
        trace_context: '105445aa7843bc8bf206b12000100000/1;o=1',
      });
      expect(typeof last.fields.latency_ms).toBe('number');
      expect(['DEBUG', 'INFO', 'WARNING', 'ERROR']).toContain(last.severity);
      if (testCase.expect.code !== undefined && testCase.expect.code !== 'paid') {
        expect(last.fields.code).toBe(testCase.expect.code);
      }
      if (testCase.expect.status >= 500) expect(last.severity).toBe('ERROR');

      if (testCase.expect.decided) {
        expect(last.fields.event).toBe(testCase.expect.status === 200 ? 'receipt.verified' : 'receipt.refused');
        for (const field of ['partner_id', 'job_id', 'payment_ref', 'receipt_kind']) {
          expect(last.fields[field], field).toEqual(expect.any(String));
        }
        // verifyAndUnlock's decision line, scoped to the same request.
        const decision = entries.filter((entry) => entry.fields.event === 'purchase.decision').at(-1)!;
        expect(decision).toBeDefined();
        expect(decision.fields).toMatchObject({
          request_id: last.fields.request_id,
          decision: testCase.expect.code,
          partner_id: last.fields.partner_id,
          job_id: last.fields.job_id,
          payment_ref: last.fields.payment_ref,
        });
        if (testCase.expect.status === 200) {
          for (const field of ['platform', 'product_id', 'environment', 'transaction_id']) {
            expect(decision.fields[field], field).toEqual(expect.any(String));
          }
        }
      } else {
        expect(entries.some((entry) => entry.fields.event === 'purchase.decision')).toBe(false);
      }
      // Every line of the request is scoped to it.
      for (const entry of entries) expect(entry.fields.request_id).toMatch(/^req-\d+$/);
    });
  }
});

describe('the redaction guard', () => {
  it('drops secret-bearing field names in any spelling', () => {
    const out = redactFields({
      receipt: 'r',
      JWS: 'j',
      originalJson: 'o',
      original_json: 'o',
      signature: 's',
      private_key_pem: 'p',
      privateKey: 'p',
      token: 't',
      'x-firebase-appcheck': 't',
      app_check_token: 't',
      Authorization: 'a',
      body: 'b',
      job_id: 'eu-1',
    });
    expect(out).toEqual({ job_id: 'eu-1' });
  });

  it('replaces JWS-, PEM- and over-long values under any name, keeps identifiers', () => {
    const jws = fx.receipts.appStore.kind === 'app-store' ? fx.receipts.appStore.jws : '';
    const out = redactFields({
      a: jws,
      b: '-----BEGIN PRIVATE KEY-----\nabc',
      c: 'x'.repeat(300),
      product_id: 'com.mycompany.photoapplication.standard',
      transaction_id: 'pt-sha256:' + 'a'.repeat(64),
      n: 3,
    });
    expect(out).toEqual({
      a: REDACTED,
      b: REDACTED,
      c: REDACTED,
      product_id: 'com.mycompany.photoapplication.standard',
      transaction_id: 'pt-sha256:' + 'a'.repeat(64),
      n: 3,
    });
  });

  it('the scoped logger redacts the context, the fields and the message', () => {
    const capture = captureLogger();
    const jws = fx.receipts.appStore.kind === 'app-store' ? fx.receipts.appStore.jws : '';
    scopedLogger(capture, { request_id: 'r', token: 'secret' }).log('INFO', jws, { receipt: jws, k: jws });
    expect(capture.entries).toEqual([
      { severity: 'INFO', message: REDACTED, fields: { request_id: 'r', k: REDACTED, event: 'purchase.detail' } },
    ]);
  });
});
