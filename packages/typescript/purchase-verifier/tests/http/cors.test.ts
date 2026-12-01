/**
 * CORS. Exact origins and preview channels of configured
 * sites are allowed; lookalikes get no CORS headers on a preflight and `403 origin_not_allowed` otherwise; no `Origin`
 * is processed without CORS headers; `Vary: Origin` on every answer; never `*`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createCorsMatcher, type HandlerResponse } from '../../src/index';
import {
  ALLOWED_ORIGIN,
  CORS,
  FAKE_REF,
  getFixtures,
  HANDLER_CASES,
  harness,
  LOCAL_ORIGIN,
  PREVIEW_ORIGIN,
  receiptBody,
  req,
  SECOND_ORIGIN,
  type Fixtures,
} from './cases';

let fx: Fixtures;
beforeAll(async () => {
  fx = await getFixtures();
});

const ALLOWED = [ALLOWED_ORIGIN, SECOND_ORIGIN, LOCAL_ORIGIN, PREVIEW_ORIGIN, 'https://example-site--live.web.app'];
const LOOKALIKES = [
  'https://example-site.web.app.evil.test',
  'https://evil--x.web.app',
  'http://example-site.web.app',
  'http://example-site--pr-12-abc.web.app',
  'https://example-site.web.app:443',
  'https://example-site.web.app/',
  'https://EXAMPLE-SITE.web.app',
  'https://x.example-site.web.app',
  'https://example-site--pr-12-abc.web.app.evil.test',
  'https://example-site--.web.app',
  'https://example-site--pr_12.web.app',
  'https://example-site--pr-12.firebaseapp.com',
  'https://evilexample-site--pr-12.web.app',
  'https://example--site--pr-12.web.app',
  'http://localhost:3000',
  'null',
  '*',
  '',
  `${ALLOWED_ORIGIN}, https://evil.test`,
];

const corsHeaderNames = (response: HandlerResponse) =>
  Object.keys(response.headers).filter((name) => name.startsWith('access-control-'));

describe('the matcher', () => {
  const matcher = createCorsMatcher(CORS);
  it.each(ALLOWED)('allows %s', (origin) => expect(matcher.isAllowed(origin)).toBe(true));
  it.each(LOOKALIKES)('refuses %j', (origin) => expect(matcher.isAllowed(origin)).toBe(false));

  it('allows no preview channel without configured sites', () => {
    expect(createCorsMatcher({ allowedOrigins: [], previewSites: [] }).isAllowed(PREVIEW_ORIGIN)).toBe(false);
  });
});

describe('preflight', () => {
  it.each(ALLOWED)('from %s → 204 with the contract headers', async (origin) => {
    const h = await harness();
    for (const path of ['/v1/receipts', '/verifier/v1/receipts', '/v1/health']) {
      const response = await h.handle(
        req({
          method: 'OPTIONS',
          path,
          origin,
          token: null,
          contentType: null,
          headers: {
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type,x-firebase-appcheck',
          },
        }),
      );
      expect(response.status).toBe(204);
      expect(response.body).toBe('');
      expect(response.headers).toEqual({
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'POST, GET',
        'access-control-allow-headers': 'content-type, x-firebase-appcheck',
        'access-control-max-age': '600',
        vary: 'Origin',
      });
    }
  });

  it.each(LOOKALIKES)('from %j → 204 without CORS headers', async (origin) => {
    const h = await harness();
    const response = await h.handle(req({ method: 'OPTIONS', origin, token: null, contentType: null }));
    expect(response.status).toBe(204);
    expect(corsHeaderNames(response)).toEqual([]);
    expect(response.headers.vary).toBe('Origin');
  });

  it('without Origin → 204 without CORS headers', async () => {
    const h = await harness();
    const response = await h.handle(req({ method: 'OPTIONS', token: null, contentType: null }));
    expect(response.status).toBe(204);
    expect(corsHeaderNames(response)).toEqual([]);
  });
});

describe('actual requests', () => {
  it.each(ALLOWED)('POST from %s → processed, Access-Control-Allow-Origin echoes it', async (origin) => {
    const h = await harness();
    const response = await h.handle(req({ origin, body: receiptBody(fx.receipts.fake, FAKE_REF) }));
    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers.vary).toBe('Origin');
  });

  it('an error answer to an allowed origin carries the CORS header too', async () => {
    const h = await harness();
    for (const request of [
      req({ origin: ALLOWED_ORIGIN, token: null }),
      req({ origin: ALLOWED_ORIGIN, path: '/nope' }),
      req({ origin: ALLOWED_ORIGIN, body: 'x' }),
    ]) {
      const response = await h.handle(request);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    }
  });

  it.each(LOOKALIKES)('POST from %j → 403 origin_not_allowed, no CORS headers, nothing unlocked', async (origin) => {
    const h = await harness();
    const response = await h.handle(req({ origin, body: receiptBody(fx.receipts.fake, FAKE_REF) }));
    expect(response.status).toBe(403);
    expect(JSON.parse(response.body)).toEqual({ error: { code: 'origin_not_allowed' } });
    expect(corsHeaderNames(response)).toEqual([]);
    expect(h.core.calls).toHaveLength(0);
  });

  it('GET health from a disallowed origin → 403', async () => {
    const h = await harness();
    const response = await h.handle(req({ method: 'GET', path: '/v1/health', origin: 'https://evil.test' }));
    expect(response.status).toBe(403);
  });

  it('no Origin → processed, no CORS headers', async () => {
    const h = await harness();
    const response = await h.handle(req({ body: receiptBody(fx.receipts.fake, FAKE_REF) }));
    expect(response.status).toBe(200);
    expect(corsHeaderNames(response)).toEqual([]);
  });
});

describe('every handler case', () => {
  it('has Vary: Origin and never a * or credentials header', async () => {
    for (const testCase of HANDLER_CASES) {
      const h = await harness(testCase.options);
      for (const request of testCase.requests(fx)) {
        for (const origin of [undefined, ALLOWED_ORIGIN, 'https://evil.test']) {
          const headers = { ...request.headers } as Record<string, string>;
          delete headers.Origin;
          if (origin !== undefined) headers.Origin = origin;
          const response = await h.handle({ ...request, headers });
          expect(response.headers.vary, testCase.name).toBe('Origin');
          expect(Object.values(response.headers)).not.toContain('*');
          expect(response.headers).not.toHaveProperty('access-control-allow-credentials');
        }
      }
    }
  });
});
