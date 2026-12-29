import { describe, expect, it } from 'vitest';
import { checkParentOrigin, readAncestorOrigins } from '../src/web/gate';

const PORTAL = 'https://portal.example';
const OTHER = 'https://www.portal.example';
const allowedOrigins = [PORTAL, OTHER, 'https://portal.example:8443', 'http://localhost:8013'];
const refused = { ok: false, reason: 'origin_not_allowed' };
const check = (origin: string, ancestorOrigins: string[] | null = [origin], allowed: string[] = allowedOrigins) =>
  checkParentOrigin({ origin, ancestorOrigins, allowedOrigins: allowed });

describe('checkParentOrigin', () => {
  it.each(allowedOrigins)('passes %s', (origin) => {
    expect(check(origin)).toEqual({ ok: true });
    expect(check(origin, null)).toEqual({ ok: true });
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['the name as a prefix', 'https://portal.example.evil.example'],
    ['the name as a suffix', 'https://evilportal.example'],
    ['the name with another ending', 'https://portal.example.com'],
    ['a subdomain not listed', 'https://a.portal.example'],
    ['a look-alike letter', 'https://pоrtal.example'],
    ['its punycode', 'https://xn--prtal-jye.example'],
    ['the listed site as a user name', 'https://portal.example@evil.example'],
    ['another scheme', 'http://portal.example'],
    ['a port not listed', 'https://portal.example:444'],
    ['the default port spelled out', 'https://portal.example:443'],
    ['a listed port with another scheme', 'https://localhost:8013'],
    ['another local port', 'http://localhost:8014'],
    ['the same machine by address', 'http://127.0.0.1:8013'],
    ['a trailing slash', 'https://portal.example/'],
    ['a trailing dot', 'https://portal.example.'],
    ['upper case', 'https://PORTAL.example'],
    ['white space', ' https://portal.example'],
    ['a part of it', 'https://portal'],
    ['a list', `${PORTAL},${OTHER}`],
    ['a wildcard', '*'],
    ['an extension', 'chrome-extension://abcdef'],
    ['a file', 'file://'],
    ['nothing', ''],
    ['an opaque origin', 'null'],
  ])('refuses %s', (_name, origin) => {
    expect(check(origin)).toEqual(refused);
    expect(check(origin, null)).toEqual(refused);
    // Not even when the browser reports only allowed ancestors.
    expect(check(origin, [PORTAL])).toEqual(refused);
  });

  it('refuses "null" and an empty origin even when they are listed', () => {
    for (const origin of ['null', '']) {
      expect(check(origin, null, [origin, PORTAL])).toEqual(refused);
      expect(check(PORTAL, [PORTAL, origin], [origin, PORTAL])).toEqual(refused);
    }
  });

  it('gives a listed wildcard no meaning', () => {
    expect(check(PORTAL, null, ['*', 'https://*.example', 'https://*'])).toEqual(refused);
  });

  it('refuses a hostile site anywhere above the portal', () => {
    expect(check(PORTAL, [PORTAL, 'https://evil.example'])).toEqual(refused);
    expect(check(PORTAL, [PORTAL, OTHER, 'https://evil.example'])).toEqual(refused);
    expect(check(PORTAL, [PORTAL, 'https://evil.example', PORTAL])).toEqual(refused);
    expect(check(PORTAL, [PORTAL, 'null'])).toEqual(refused);
  });

  it('passes a listed site inside another listed site', () => {
    expect(check(PORTAL, [PORTAL, OTHER])).toEqual({ ok: true });
  });

  it('refuses everybody without a list', () => {
    expect(check(PORTAL, null, [])).toEqual(refused);
    expect(check(PORTAL, null, undefined)).toEqual({ ok: true }); // the default list of this test
    // A config that lost its type: a text would otherwise match by substring.
    for (const broken of [`${PORTAL} ${OTHER}`, null, { 0: PORTAL }]) {
      const input = { origin: PORTAL, ancestorOrigins: null, allowedOrigins: broken as unknown as string[] };
      expect(checkParentOrigin(input)).toEqual(refused);
    }
  });
});

describe('readAncestorOrigins', () => {
  it('copies the list', () => {
    const list = { length: 2, 0: PORTAL, 1: OTHER, item: () => null, contains: () => true };
    expect(readAncestorOrigins({ location: { ancestorOrigins: list } })).toEqual([PORTAL, OTHER]);
    expect(readAncestorOrigins({ location: { ancestorOrigins: { length: 0 } } })).toEqual([]);
  });

  it('is null when the browser has none', () => {
    expect(readAncestorOrigins({ location: {} })).toBeNull();
    expect(readAncestorOrigins({})).toBeNull();
  });

  it('is null when reading it throws', () => {
    const throwing = {
      get ancestorOrigins(): never {
        throw new Error('denied');
      },
    };
    expect(readAncestorOrigins({ location: throwing })).toBeNull();
    const badList = {
      length: 1,
      get 0(): never {
        throw new Error('denied');
      },
    };
    expect(readAncestorOrigins({ location: { ancestorOrigins: badList } })).toBeNull();
  });
});
