import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildWebSchemas, reduceSchema, webSchemaOf } from '../scripts/web-schemas';
import { parseWebToHost, Surface, WebToHost, type ParseResult } from '../src';
import { WEB_SCHEMAS } from '../src/generated/web-schemas';
import { parsePageMessage } from '../src/web-host';
import { checkAgainst } from '../src/web/validate';
import { envelopeJson, invalidWebPageToHost, validWebPageToHost, validWebToHost } from './helpers';

/** Everything but the wording of the error. */
const comparable = (result: ParseResult<unknown>) => (result.ok ? result : { ...result, error: '' });

/** The same verdict and, when it passes, the same output, from Zod and from the script's validator. */
function expectParity(raw: string): void {
  const ours = comparable(parsePageMessage(raw));
  const zod = comparable(parseWebToHost(raw, Surface.web));
  expect(ours, raw).toEqual(zod);
}

const fixtures = [validWebPageToHost, invalidWebPageToHost].flatMap((table) =>
  Object.entries(table).flatMap(([type, payloads]) => payloads.map((payload) => envelopeJson(type, payload))),
);

describe('generated web schemas', () => {
  it('are up to date (regenerate: npm run --workspace packages/embed-protocol schema)', () => {
    expect(WEB_SCHEMAS).toEqual(buildWebSchemas());
  });

  it('refuse what the validator does not know', () => {
    expect(() => webSchemaOf(z.string().max(3))).toThrow(/maxLength/);
    expect(() => webSchemaOf(z.object({ a: z.array(z.number().int()) }))).toThrow(/minimum|maximum|type/);
    expect(() => webSchemaOf(z.record(z.string(), z.string()))).toThrow(/propertyNames|additionalProperties/);
    expect(() => webSchemaOf(z.strictObject({}))).toThrow(/additionalProperties/);
    expect(() => webSchemaOf(z.email())).toThrow();
    expect(() => reduceSchema({ type: ['string', 'null'] })).toThrow(/type/);
  });

  it('refuse a rule that JSON Schema would lose', () => {
    expect(() => webSchemaOf(z.string().refine((s) => s !== 'x'))).toThrow(/custom/);
    expect(() => webSchemaOf(z.object({ a: z.string().trim() }))).toThrow(/overwrite/);
    expect(() => webSchemaOf(z.string().regex(/a/i))).toThrow(/flags/);
    expect(() => webSchemaOf(z.url())).toThrow(/http/);
    expect(() => webSchemaOf(z.url({ protocol: /^ftp$/ }))).toThrow(/http/);
  });
});

describe('parity with Zod', () => {
  it.each(fixtures)('fixture %#', (raw) => {
    expectParity(raw);
  });

  it('for app-only types, unknown types and broken envelopes', () => {
    for (const [type, payload] of Object.entries(validWebToHost)) expectParity(envelopeJson(type, payload));
    for (const type of ['', 'toString', '__proto__', 'constructor', 'hasOwnProperty', 'purchase.result']) {
      expectParity(envelopeJson(type, {}));
    }
    for (const raw of [
      '',
      'x',
      'null',
      '1',
      '"hello"',
      '[]',
      '{}',
      '{"v":1,"id":"a","type":"close"}',
      '{"v":2,"id":"a","type":"hello","payload":{}}',
      '{"v":1e999,"id":"a","type":"close","payload":{}}',
      '{"v":"1","id":"a","type":"close","payload":{}}',
      '{"v":1,"id":"","type":"close","payload":{}}',
      '{"v":1,"id":"a","type":"close","payload":{},"replyTo":""}',
      '{"v":1,"id":"a","type":"close","payload":{},"replyTo":"b","extra":1}',
      '{"v":1,"id":"a","type":"close","payload":{"__proto__":{"x":1}},"__proto__":{"y":1}}',
    ]) {
      expectParity(raw);
    }
  });

  it('for artifact links', () => {
    const [completed] = validWebPageToHost[WebToHost.jobCompleted] as [{ artifacts: object[] }];
    for (const url of [
      'HTTPS://files.example/x',
      ' https://files.example/x ',
      'https://files.exa\nmple/x',
      '\thttps://files.example/x',
      'https:files.example',
      'https:/files.example',
      'https://',
      'https://?x',
      'https://user:pass@files.example/',
      'https://files.example:99999/',
      'http://[::1]/x',
      'https://[::1',
      'https://exa mple/',
      'https://\u0000',
      'java\nscript:alert(1)',
      'blob:https://files.example/x',
      'ftp://files.example/x',
      '//files.example/x',
      'https://pliki.przykład/zdjęcie',
    ]) {
      expectParity(
        envelopeJson(WebToHost.jobCompleted, { ...completed, artifacts: [{ ...completed.artifacts[0], url }] }),
      );
    }
  });

  it('for random changes of the fixtures', () => {
    const odd = fc.oneof(
      fc.constantFrom<unknown>(null, '', ' ', 0, 1, -1, 1.5, true, false, [], {}, [{}], 'https://a.example', 'null'),
      fc.string({ unit: 'binary', maxLength: 12 }),
      fc.jsonValue({ maxDepth: 2 }),
    );
    const change = fc.record({
      at: fc.array(fc.nat(), { minLength: 1, maxLength: 5 }),
      how: fc.constantFrom('replace', 'delete', 'add', 'insert'),
      value: odd,
      key: fc.constantFrom('x', '__proto__', 'constructor', 'message', 'paymentRef', 'jobId', 'fatal', 'title'),
      char: fc.constantFrom(' ', '\n', '\t', '\u0000', '\u00a0', 'A', '0', '-', '\ud800'),
    });
    fc.assert(
      fc.property(fc.constantFrom(...fixtures), fc.array(change, { minLength: 1, maxLength: 3 }), (raw, changes) => {
        const message = JSON.parse(raw) as Record<string, unknown>;
        for (const { at, how, value: shared, key, char } of changes) {
          const value = structuredClone(shared); // later changes edit it in place
          let holder: Record<string, unknown> = message;
          let name = 'payload';
          for (const step of at) {
            const names = Object.keys(holder);
            name = names[step % Math.max(names.length, 1)] ?? 'payload';
            const next = holder[name];
            if (typeof next !== 'object' || next === null || step % 3 === 0) break;
            holder = next as Record<string, unknown>;
          }
          const current = holder[name];
          if (how === 'delete') delete holder[name];
          else if (how === 'add')
            Object.defineProperty(holder, key, { value, enumerable: true, configurable: true, writable: true });
          else if (how === 'insert' && typeof current === 'string') {
            const place = (at[0] ?? 0) % (current.length + 1);
            holder[name] = current.slice(0, place) + char + current.slice(place);
          } else holder[name] = value;
        }
        expectParity(JSON.stringify(message));
      }),
      { numRuns: 5_000 },
    );
  });
});

describe('checkAgainst', () => {
  it('names the place of the first problem, never the value', () => {
    const check = checkAgainst(WEB_SCHEMAS.payloads['job.completed'] as never);
    const [completed] = validWebPageToHost[WebToHost.jobCompleted] as [{ artifacts: object[] }];
    const bad = { ...completed, artifacts: [{ ...completed.artifacts[0], url: 'javascript:secret' }] };
    expect(check(bad)).toEqual({ ok: false, error: 'artifacts.0.url: expected an http or https URL' });
  });
});
