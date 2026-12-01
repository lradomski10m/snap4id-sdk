import { parseSettings, DEFAULT_ORIGIN, type SettingsEnv } from '../src/settings';

const valid: SettingsEnv = {
  EXPO_PUBLIC_SNAP4ID_PARTNER_ID: 'my-partner',
};

function problems(env: SettingsEnv, dev = true): string[] {
  const result = parseSettings(env, dev);
  if (result.ok) throw new Error('expected problems');
  return result.problems;
}

describe('parseSettings', () => {
  it('trusts a non-production HTTPS origin set at build time, never a local HTTP one', () => {
    const at = (origin: string) => parseSettings({ ...valid, EXPO_PUBLIC_SNAP4ID_ORIGIN: origin }, false);
    expect(at('https://staging.example/')).toMatchObject({ settings: { trustedOrigins: ['https://staging.example'] } });
    expect(at('https://snap4.id')).toMatchObject({ settings: { trustedOrigins: [] } });
    expect(at('http://127.0.0.1:3100')).toMatchObject({ settings: { trustedOrigins: [] } });
  });

  it('opts into allowLocalOrigins only for an http loopback origin', () => {
    const at = (origin: string) => parseSettings({ ...valid, EXPO_PUBLIC_SNAP4ID_ORIGIN: origin }, false);
    expect(at('http://127.0.0.1:3100')).toMatchObject({ settings: { allowLocalOrigins: true } });
    expect(at('http://10.0.2.2:3100')).toMatchObject({ settings: { allowLocalOrigins: true } });
    for (const o of [
      'https://snap4.id',
      'https://staging.example',
      'http://example.com',
      'http://lan-host.example:3100',
    ]) {
      expect(at(o)).toMatchObject({ settings: { allowLocalOrigins: false } });
    }
  });

  it('defaults to built-in purchases, verifier trust and the production origin', () => {
    const result = parseSettings(valid, false);
    expect(result).toEqual({
      ok: true,
      settings: {
        origin: DEFAULT_ORIGIN,
        trustedOrigins: [],
        allowLocalOrigins: false,
        partnerId: 'my-partner',
        purchases: 'built-in',
        trust: 'verifier',
        backendUrl: undefined,
        testStore: false,
      },
    });
  });

  it('names the variable of each problem', () => {
    expect(problems({})).toEqual([expect.stringContaining('EXPO_PUBLIC_SNAP4ID_PARTNER_ID')]);
    expect(problems({ ...valid, EXPO_PUBLIC_SNAP4ID_PARTNER_ID: 'Bad Id' })[0]).toContain('PARTNER_ID');
    expect(problems({ ...valid, EXPO_PUBLIC_SNAP4ID_PURCHASES: 'both' })[0]).toContain('SNAP4ID_PURCHASES');
    expect(problems({ ...valid, EXPO_PUBLIC_SNAP4ID_TRUST: 'none' })[0]).toContain('SNAP4ID_TRUST');
    expect(problems({ ...valid, EXPO_PUBLIC_SNAP4ID_ORIGIN: 'snap4.id' })[0]).toContain('SNAP4ID_ORIGIN');
  });

  it('requires a backend URL with backend trust, and a well-formed one when given', () => {
    expect(problems({ ...valid, EXPO_PUBLIC_SNAP4ID_TRUST: 'backend' })[0]).toContain('PARTNER_BACKEND_URL');
    expect(problems({ ...valid, EXPO_PUBLIC_PARTNER_BACKEND_URL: 'ftp://x' })[0]).toContain('PARTNER_BACKEND_URL');
    const ok = parseSettings(
      { ...valid, EXPO_PUBLIC_SNAP4ID_TRUST: 'backend', EXPO_PUBLIC_PARTNER_BACKEND_URL: 'https://api.example.com' },
      false,
    );
    expect(ok).toMatchObject({ ok: true, settings: { trust: 'backend', backendUrl: 'https://api.example.com' } });
  });

  it('turns the test store on only in development builds', () => {
    const env = { ...valid, EXPO_PUBLIC_SNAP4ID_TEST_STORE: '1' };
    expect(parseSettings(env, true)).toMatchObject({ settings: { testStore: true } });
    expect(parseSettings(env, false)).toMatchObject({ settings: { testStore: false } });
  });
});
