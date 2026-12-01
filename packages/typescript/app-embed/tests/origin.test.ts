import { describe, expect, it } from '@jest/globals';
import {
  checkOrigin,
  DEFAULT_ORIGIN,
  launchUrl,
  originOf,
  parseTrustedOrigins,
  resolveConfig,
  SNAP4ID_ORIGINS,
} from '../src/core';

describe('origin policy', () => {
  it('accepts the allow-listed HTTPS origins in release', () => {
    for (const origin of SNAP4ID_ORIGINS) {
      expect(checkOrigin(`${origin}/embed/p`)).toBe(true);
      expect(checkOrigin(origin)).toBe(true);
    }
    expect(checkOrigin('HTTPS://SNAP4.ID/embed/p')).toBe(true);
  });

  it.each(['http://127.0.0.1:8090/embed/p', 'http://10.0.2.2:8090/embed/p', 'http://localhost:8090/embed/p'])(
    'refuses %s in release',
    (url) => expect(checkOrigin(url)).toBe(false),
  );

  it.each(['http://127.0.0.1:8090/embed/p', 'http://127.0.0.1/embed/p', 'http://10.0.2.2:8090/embed/p'])(
    'accepts %s in a development build',
    (url) => expect(checkOrigin(url, { dev: true })).toBe(true),
  );

  it.each([
    'http://192.168.0.42:3101/embed/p',
    'http://10.1.2.3:3101/embed/p',
    'http://172.16.0.5/embed/p',
    'http://172.31.255.254:80/embed/p',
  ])('accepts private LAN %s in a development build only', (url) => {
    expect(checkOrigin(url, { dev: true })).toBe(true);
    expect(checkOrigin(url)).toBe(false);
  });

  it.each([
    'http://8.8.8.8:3101/embed/p',
    'http://172.32.0.1:3101/embed/p',
    'http://172.15.0.1:3101/embed/p',
    'http://192.169.1.1:3101/embed/p',
    'http://192.168.0.256:3101/embed/p',
    'http://192.168.0.1.evil.test/embed/p',
    'http://mac.local:3101/embed/p',
    'https://192.168.0.42:3101/embed/p',
  ])('refuses %s even in a development build', (url) => expect(checkOrigin(url, { dev: true })).toBe(false));

  it.each([
    'http://snap4.id/embed/p', // downgraded scheme
    'https://snap4.id.evil.test/embed/p', // allow-listed host as a prefix
    'https://evil.test/https://snap4.id',
    'https://snap4.id@evil.test/embed/p', // userinfo trick
    'https://evil.web.app/embed/p',
    'https://staging.example.evil.test',
    'http://127.0.0.1.evil.test:8090/embed/p', // loopback as a prefix
    'http://10.0.2.2.evil.test:8090/embed/p', // 10.0.2.2 as a prefix
    'http://127.0.0.1:80901x/embed/p',
    'https://127.0.0.1:8090/embed/p', // loopback is HTTP only
    'ftp://snap4.id/embed/p',
    'javascript:alert(1)',
    'about:blank',
    'snap4.id/embed/p',
    '',
  ])('refuses %s, also in a development build where it is not loopback or allow-listed', (url) => {
    expect(checkOrigin(url)).toBe(false);
    expect(checkOrigin(url, { dev: true })).toBe(false);
  });

  it('allows production only by default', () => {
    expect(SNAP4ID_ORIGINS).toEqual(['https://snap4.id']);
  });

  it('accepts a trusted HTTPS origin in every build, exactly', () => {
    const trusted = ['https://staging.example'];
    expect(checkOrigin('https://staging.example/embed/p')).toBe(false);
    expect(checkOrigin('https://staging.example/embed/p', { trusted })).toBe(true);
    expect(checkOrigin('https://staging.example/embed/p', { trusted, dev: true })).toBe(true);
    for (const url of [
      'http://staging.example/embed/p', // downgraded scheme
      'https://staging.example.evil.test/embed/p',
      'https://x.staging.example/embed/p',
      'https://staging.example:8443/embed/p',
    ]) {
      expect(checkOrigin(url, { trusted })).toBe(false);
    }
    // Never a cleartext origin, even if one slipped into the list unvalidated.
    expect(checkOrigin('http://staging.example/embed/p', { trusted: ['http://staging.example'] })).toBe(false);
  });

  it('validates trustedOrigins: exact https origins only, lowercased', () => {
    expect(parseTrustedOrigins(['HTTPS://Staging.Example', 'https://a.example:8443'])).toEqual({
      origins: ['https://staging.example', 'https://a.example:8443'],
    });
    for (const bad of [
      'http://staging.example',
      'https://staging.example/',
      'https://staging.example/embed',
      'https://u:p@staging.example',
      'https://staging.example?x=1',
      'https://localhost',
      'staging.example',
      '',
      42,
    ]) {
      expect(parseTrustedOrigins([bad])).toHaveProperty('error');
    }
  });

  it('refuses a config with a bad trusted origin', () => {
    const base = { partnerId: 'p', purchases: 'built-in' as const, onCompleted: () => undefined };
    expect(resolveConfig({ ...base, trustedOrigins: ['https://staging.example'] }).trustedOrigins).toEqual([
      'https://staging.example',
    ]);
    expect(resolveConfig(base).trustedOrigins).toEqual([]);
    expect(() => resolveConfig({ ...base, trustedOrigins: ['http://staging.example'] })).toThrow('trustedOrigins');
  });

  it('allowLocalOrigins (test-only): default refuses; true accepts loopback only, in a release build', () => {
    const base = { partnerId: 'p', purchases: 'built-in' as const, onCompleted: () => undefined };
    expect(resolveConfig(base).allowLocalOrigins).toBeUndefined();
    expect(() => resolveConfig({ ...base, allowLocalOrigins: 'yes' as never })).toThrow('allowLocalOrigins');
    for (const url of ['http://127.0.0.1:3100/embed/p', 'http://10.0.2.2:3100/embed/p', 'http://127.0.0.1/embed/p']) {
      expect(checkOrigin(url)).toBe(false);
      expect(checkOrigin(url, { allowLocal: false })).toBe(false);
      expect(checkOrigin(url, { allowLocal: true })).toBe(true);
    }
    for (const url of [
      'http://example.com/embed/p',
      'http://lan-host.example:3100/embed/p',
      'http://localhost:3100/embed/p',
      'http://127.0.0.1.evil.com/embed/p',
      'https://127.0.0.1:3100/embed/p',
      'http://snap4.id/embed/p',
    ]) {
      expect(checkOrigin(url, { allowLocal: true })).toBe(false);
    }
  });

  it('treats a port as part of the origin', () => {
    expect(checkOrigin('https://snap4.id:8443/embed/p')).toBe(false);
    expect(originOf('http://127.0.0.1:8090/x?y#z')).toBe('http://127.0.0.1:8090');
    expect(originOf('nope')).toBeNull();
  });

  it('builds the launch URL for a new job and for resuming one', () => {
    expect(launchUrl(DEFAULT_ORIGIN, 'partner-1')).toBe('https://snap4.id/embed/partner-1');
    expect(launchUrl('http://127.0.0.1:8090/', 'partner-1', 'eu-1111')).toBe(
      'http://127.0.0.1:8090/embed/partner-1/job/eu-1111',
    );
    expect(launchUrl(DEFAULT_ORIGIN, 'a b/c', 'eu 1/2')).toBe('https://snap4.id/embed/a%20b%2Fc/job/eu%201%2F2');
  });
});
