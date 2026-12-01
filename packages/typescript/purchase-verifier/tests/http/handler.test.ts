/**
 * The framework-neutral receipt handler: paths with the optional `/verifier` prefix,
 * methods, health, the 64 KiB limit, schema refusals, the check order (authentication before the body), and the answer
 * shapes `{ status: 'paid' }` / `{ error: { code } }`.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { allowUnauthenticated, createReceiptHandler, matchRoute, VERIFIER_ANSWERS } from '../../src/index';
import {
  ALLOWED_ORIGIN,
  CORS,
  FAKE_REF,
  getFixtures,
  HANDLER_CASES,
  harness,
  IOS_REF,
  PLAY_REF,
  receiptBody,
  req,
  TEST_POLICY,
  type Fixtures,
} from './cases';

let fx: Fixtures;
beforeAll(async () => {
  fx = await getFixtures();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('handler cases', () => {
  for (const testCase of HANDLER_CASES) {
    it(testCase.name, async () => {
      const h = await harness(testCase.options);
      let response;
      for (const request of testCase.requests(fx)) response = await h.handle(request);
      expect(response!.status).toBe(testCase.expect.status);
      if (testCase.expect.code !== undefined && testCase.expect.code !== 'paid') {
        expect(response!.status).toBe(VERIFIER_ANSWERS[testCase.expect.code].status);
      }
      if ('body' in testCase.expect) {
        expect(JSON.parse(response!.body)).toEqual(testCase.expect.body);
        expect(response!.headers['content-type']).toBe('application/json; charset=utf-8');
        expect(response!.headers['cache-control']).toBe('no-store');
      }
      if (response!.status === 204) expect(response!.body).toBe('');
    });
  }
});

describe('paths', () => {
  it('/v1/receipts and /verifier/v1/receipts give identical answers', async () => {
    const pairs = [
      [fx.receipts.fake, FAKE_REF],
      [fx.receipts.appStore, IOS_REF],
      [fx.receipts.play, PLAY_REF],
      [fx.receipts.badPlay, PLAY_REF],
    ] as const;
    for (const [receipt, ref] of pairs) {
      const body = receiptBody(receipt, ref);
      const a = await (await harness()).handle(req({ path: '/v1/receipts', body }));
      const b = await (await harness()).handle(req({ path: '/verifier/v1/receipts', body }));
      expect(b).toEqual(a);
    }
  });

  it('matchRoute strips exactly one /verifier segment', () => {
    expect(matchRoute('/v1/receipts')).toBe('receipts');
    expect(matchRoute('/verifier/v1/receipts')).toBe('receipts');
    expect(matchRoute('/verifier/v1/health#x')).toBe('health');
    expect(matchRoute('/verifier/verifier/v1/receipts')).toBeNull();
    expect(matchRoute('/VERIFIER/v1/receipts')).toBeNull();
    expect(matchRoute('/v1/%72eceipts')).toBeNull();
    expect(matchRoute('//v1/receipts')).toBeNull();
    expect(matchRoute('')).toBeNull();
  });

  it('405 names the allowed methods', async () => {
    const h = await harness();
    expect((await h.handle(req({ method: 'GET' }))).headers.allow).toBe('POST, OPTIONS');
    expect((await h.handle(req({ method: 'DELETE', path: '/v1/health' }))).headers.allow).toBe('GET, OPTIONS');
  });
});

describe('check order', () => {
  it('a refused authentication never parses the body', async () => {
    const h = await harness();
    const parse = vi.spyOn(JSON, 'parse');
    const response = await h.handle(req({ token: null, body: receiptBody(fx.receipts.fake, FAKE_REF) }));
    expect(response.status).toBe(401);
    expect(parse).not.toHaveBeenCalled();
    expect(h.core.calls).toHaveLength(0);
  });

  it('a disallowed origin is refused before authentication runs', async () => {
    const h = await harness();
    const response = await h.handle(
      req({ origin: 'https://evil.test', body: receiptBody(fx.receipts.fake, FAKE_REF) }),
    );
    expect(response.status).toBe(403);
    expect(h.auth.calls).toBe(0);
  });

  it('unknown paths, wrong methods, health and preflights never run authentication', async () => {
    const h = await harness();
    await h.handle(req({ path: '/v2/receipts' }));
    await h.handle(req({ method: 'GET' }));
    await h.handle(req({ method: 'GET', path: '/v1/health', token: null }));
    await h.handle(req({ method: 'OPTIONS', origin: ALLOWED_ORIGIN, token: null }));
    expect(h.auth.calls).toBe(0);
  });

  it('authentication runs before the size check and the schema', async () => {
    const h = await harness();
    expect((await h.handle(req({ body: new Uint8Array(70_000) }))).status).toBe(413);
    expect((await h.handle(req({ body: 'nope' }))).status).toBe(400);
    expect(h.auth.calls).toBe(2);
  });

  it('the authentication hook sees lower-case headers and never the body', async () => {
    const seen: unknown[] = [];
    const handle = createReceiptHandler({
      configSource: { getConfig: async () => null, getUnlockKey: async () => null },
      policy: TEST_POLICY,
      unlockClientFor: () => {
        throw new Error('not reached');
      },
      cors: CORS,
      authenticate: (request) => {
        seen.push(request);
        return { ok: false, code: 'app_check_failed' };
      },
    });
    await handle(req({ body: receiptBody(fx.receipts.fake, FAKE_REF) }));
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toHaveProperty('body');
    expect(seen[0]).toMatchObject({ method: 'POST', path: '/v1/receipts' });
    expect(Object.keys((seen[0] as { headers: object }).headers).every((name) => name === name.toLowerCase())).toBe(
      true,
    );
  });
});

describe('robustness', () => {
  it('never throws: a failing config source answers 500 internal_error', async () => {
    const handle = createReceiptHandler({
      configSource: {
        getConfig: async () => {
          throw new Error('boom');
        },
        getUnlockKey: async () => null,
      },
      policy: TEST_POLICY,
      unlockClientFor: () => {
        throw new Error('not reached');
      },
      cors: CORS,
      authenticate: allowUnauthenticated,
    });
    const response = await handle(req({ body: receiptBody(fx.receipts.fake, FAKE_REF) }));
    expect(response.status).toBe(500);
    expect(JSON.parse(response.body)).toEqual({ error: { code: 'internal_error' } });
  });

  it('allowUnauthenticated processes a request without a token', async () => {
    const handle = createReceiptHandler({
      configSource: { getConfig: async () => null, getUnlockKey: async () => null },
      policy: TEST_POLICY,
      unlockClientFor: () => {
        throw new Error('not reached');
      },
      cors: CORS,
      authenticate: allowUnauthenticated,
    });
    const response = await handle(req({ token: null, body: receiptBody(fx.receipts.fake, FAKE_REF) }));
    expect(JSON.parse(response.body)).toEqual({ error: { code: 'unknown_partner' } });
  });

  it('a non-numeric Content-Length is refused as too large', async () => {
    const h = await harness();
    const response = await h.handle(
      req({ body: receiptBody(fx.receipts.fake, FAKE_REF), headers: { 'content-length': 'lots' } }),
    );
    expect(response.status).toBe(413);
  });

  it('every error answer has exactly { error: { code } }', async () => {
    const h = await harness();
    for (const request of [req({ path: '/x' }), req({ method: 'GET' }), req({ token: null }), req({ body: '1' })]) {
      const body = JSON.parse((await h.handle(request)).body) as object;
      expect(Object.keys(body)).toEqual(['error']);
      expect(Object.keys((body as { error: object }).error)).toEqual(['code']);
    }
  });
});
