import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AndroidAppSchema,
  ConfigInvalid,
  createFileConfigSource,
  createMemoryConfigSource,
  IosAppSchema,
  loadPartnerConfig,
  loadUnlockKey,
  PartnerConfigSchema,
  UnlockKeyRecordSchema,
  withCache,
  type PartnerConfigSource,
} from '../src/index';

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PLAY_KEY = rsa.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const ED = generateKeyPairSync('ed25519');
const ED_PEM = ED.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

/** The documented partner configuration example, with a real key. */
function demoConfig(): Record<string, unknown> {
  return {
    partner_id: 'demo-autoszkola',
    apps: {
      ios: { bundle_id: 'pl.snap4id.demo.autoszkola', product_ids: ['pl.snap4id.demo.photo'] },
      android: {
        package_name: 'pl.snap4id.demo.autoszkola',
        product_ids: ['pl.snap4id.demo.photo.play'],
        play_public_key: PLAY_KEY,
      },
    },
    allowed_environments: ['production', 'sandbox', 'xcode', 'test'],
    sandbox_in_prod_until: '2026-12-15T00:00:00Z',
  };
}

const demoKey = () => ({ key_id: 'snap4id-verifier-20261124-a1b2c3', private_key_pem: ED_PEM });

/** Deep clone with one change at a dotted path (`undefined` deletes). */
function withChange(doc: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const copy = structuredClone(doc);
  const parts = path.split('.');
  let node = copy as Record<string, unknown>;
  for (const part of parts.slice(0, -1)) node = node[part] as Record<string, unknown>;
  const last = parts.at(-1) as string;
  if (value === undefined) delete node[last];
  else node[last] = value;
  return copy;
}

const configOk = (doc: unknown) => PartnerConfigSchema.safeParse(doc).success;
const keyOk = (doc: unknown) => UnlockKeyRecordSchema.safeParse(doc).success;

describe('PartnerConfigSchema', () => {
  it('accepts the documented demo configuration', () => {
    expect(configOk(demoConfig())).toBe(true);
  });

  it('partner_id: ^[a-z0-9][a-z0-9-]{1,31}$', () => {
    for (const ok of ['ab', 'demo-autoszkola', '0a', `a${'b'.repeat(31)}`]) {
      expect(configOk(withChange(demoConfig(), 'partner_id', ok)), ok).toBe(true);
    }
    for (const bad of ['a', '-ab', 'Demo', 'demo_x', 'demo.x', `a${'b'.repeat(32)}`, '../etc', '']) {
      expect(configOk(withChange(demoConfig(), 'partner_id', bad)), bad).toBe(false);
    }
  });

  it('apps: at least one app; either alone is enough', () => {
    expect(configOk(withChange(demoConfig(), 'apps', {}))).toBe(false);
    expect(configOk(withChange(demoConfig(), 'apps.ios', undefined))).toBe(true);
    expect(configOk(withChange(demoConfig(), 'apps.android', undefined))).toBe(true);
    expect(configOk(withChange(demoConfig(), 'apps', undefined))).toBe(false);
  });

  it('product_ids: non-empty, unique, ^[A-Za-z0-9][A-Za-z0-9._-]{0,149}$', () => {
    for (const app of ['ios', 'android']) {
      const at = `apps.${app}.product_ids`;
      expect(configOk(withChange(demoConfig(), at, []))).toBe(false);
      expect(configOk(withChange(demoConfig(), at, ['a.b', 'a.b']))).toBe(false);
      expect(configOk(withChange(demoConfig(), at, ['a.b', 'A_b-1']))).toBe(true);
      expect(configOk(withChange(demoConfig(), at, ['x'.repeat(150)]))).toBe(true);
      for (const bad of ['x'.repeat(151), '.a', '-a', 'a b', 'a/b', '']) {
        expect(configOk(withChange(demoConfig(), at, [bad])), `${app} ${bad}`).toBe(false);
      }
    }
  });

  it('bundle id / package name: ^[A-Za-z][A-Za-z0-9_-]*(\\.[A-Za-z0-9_-]+)+$', () => {
    for (const at of ['apps.ios.bundle_id', 'apps.android.package_name']) {
      for (const ok of ['pl.snap4id', 'Com.Example_1.app-x', 'a.b.c.d']) {
        expect(configOk(withChange(demoConfig(), at, ok)), ok).toBe(true);
      }
      for (const bad of ['snap4id', '1pl.snap4id', 'pl..snap4id', 'pl.snap4id.', '.pl.snap4id', 'pl.snap 4id', '']) {
        expect(configOk(withChange(demoConfig(), at, bad)), bad).toBe(false);
      }
    }
  });

  it('play_public_key: base64 DER SPKI of an RSA key', () => {
    const at = 'apps.android.play_public_key';
    const ecSpki = generateKeyPairSync('ec', { namedCurve: 'P-256' })
      .publicKey.export({ format: 'der', type: 'spki' })
      .toString('base64');
    const pem = rsa.publicKey.export({ format: 'pem', type: 'spki' }).toString();
    const pkcs1 = rsa.publicKey.export({ format: 'der', type: 'pkcs1' }).toString('base64');
    for (const bad of [ecSpki, pem, pkcs1, 'not base64!', '', 'AAAA', `${PLAY_KEY}\n`, PLAY_KEY.slice(0, -8)]) {
      expect(configOk(withChange(demoConfig(), at, bad))).toBe(false);
    }
  });

  it('allowed_environments: non-empty, unique, subset of production/sandbox/xcode/test', () => {
    const at = 'allowed_environments';
    expect(configOk(withChange(demoConfig(), at, ['production']))).toBe(true);
    expect(configOk(withChange(demoConfig(), at, []))).toBe(false);
    expect(configOk(withChange(demoConfig(), at, ['production', 'production']))).toBe(false);
    expect(configOk(withChange(demoConfig(), at, ['Production']))).toBe(false);
    expect(configOk(withChange(demoConfig(), at, ['staging']))).toBe(false);
  });

  it('sandbox_in_prod_until: optional ISO 8601 date-time with offset', () => {
    const at = 'sandbox_in_prod_until';
    for (const ok of [undefined, '2026-12-15T00:00:00Z', '2026-12-15T01:00:00+01:00', '2026-12-15T00:00:00.123Z']) {
      expect(configOk(withChange(demoConfig(), at, ok)), String(ok)).toBe(true);
    }
    for (const bad of ['2026-12-15', '2026-12-15T00:00:00', 'tomorrow', 1765756800000, '2026-13-01T00:00:00Z']) {
      expect(configOk(withChange(demoConfig(), at, bad)), String(bad)).toBe(false);
    }
  });

  it('refuses unknown fields at every level', () => {
    for (const at of ['extra', 'apps.extra', 'apps.ios.extra', 'apps.android.extra']) {
      expect(configOk(withChange(demoConfig(), at, 1)), at).toBe(false);
    }
  });

  it('validates the apps of every services embed-contract.json sample', () => {
    const contract = JSON.parse(
      readFileSync(new URL('../../../../contracts/embed-contract.json', import.meta.url), 'utf8'),
    ) as {
      embed_config: {
        verifier_config_alignment: { path: string; fields: Record<string, string[]> };
        samples: { name: string; body: { apps?: Record<string, unknown> } }[];
      };
    };
    const { verifier_config_alignment: alignment, samples } = contract.embed_config;
    // The aligned fields are exactly this schema's app fields.
    expect(alignment.path).toBe('apps');
    expect(Object.keys(alignment.fields).sort()).toEqual(['android', 'ios']);
    expect([...alignment.fields.ios!].sort()).toEqual(Object.keys(IosAppSchema.shape).sort());
    expect([...alignment.fields.android!].sort()).toEqual(Object.keys(AndroidAppSchema.shape).sort());
    const withApps = samples.filter((sample) => sample.body.apps !== undefined);
    expect(withApps.length).toBeGreaterThan(0);
    for (const sample of withApps) {
      expect(configOk({ ...demoConfig(), apps: sample.body.apps }), sample.name).toBe(true);
    }
  });
});

describe('UnlockKeyRecordSchema', () => {
  it('accepts the contract example shape', () => {
    expect(keyOk(demoKey())).toBe(true);
  });

  it('key_id: 1..128 printable characters', () => {
    expect(keyOk({ ...demoKey(), key_id: 'k' })).toBe(true);
    expect(keyOk({ ...demoKey(), key_id: 'k'.repeat(128) })).toBe(true);
    for (const bad of ['', 'k'.repeat(129), 'a b', 'a\nb', 'zażółć', 'a\u0000']) {
      expect(keyOk({ ...demoKey(), key_id: bad }), JSON.stringify(bad)).toBe(false);
    }
  });

  it('private_key_pem: PKCS #8 Ed25519 only', () => {
    const ecPem = generateKeyPairSync('ec', { namedCurve: 'P-256' })
      .privateKey.export({ format: 'pem', type: 'pkcs8' })
      .toString();
    const rsaPem = rsa.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    const encrypted = ED.privateKey
      .export({ format: 'pem', type: 'pkcs8', cipher: 'aes-256-cbc', passphrase: 'x' })
      .toString();
    const publicPem = ED.publicKey.export({ format: 'pem', type: 'spki' }).toString();
    for (const bad of [
      ecPem,
      rsaPem,
      encrypted,
      publicPem,
      '',
      'not a key',
      ED_PEM.replace(/[A-Za-z]{8}/, 'AAAAAAAA'),
    ]) {
      expect(keyOk({ ...demoKey(), private_key_pem: bad })).toBe(false);
    }
  });

  it('is strict', () => {
    expect(keyOk({ ...demoKey(), public_key_pem: 'x' })).toBe(false);
    expect(keyOk({ key_id: 'k' })).toBe(false);
  });
});

describe('loading', () => {
  it('parses the Play key and keeps the document', () => {
    const loaded = loadPartnerConfig(demoConfig(), 'demo-autoszkola', 'test');
    expect(loaded.playPublicKey?.asymmetricKeyType).toBe('rsa');
    expect(loaded.apps.ios?.bundle_id).toBe('pl.snap4id.demo.autoszkola');
    const iosOnly = loadPartnerConfig(withChange(demoConfig(), 'apps.android', undefined), 'demo-autoszkola', 'test');
    expect(iosOnly.playPublicKey).toBeNull();
  });

  it('refuses a configuration whose partner_id is not the lookup id', () => {
    expect(() => loadPartnerConfig(demoConfig(), 'other-partner', 'where')).toThrow(ConfigInvalid);
    expect(() => loadPartnerConfig(demoConfig(), 'other-partner', 'where')).toThrow(/partner_id/);
  });

  it('names the document and the failing field path', () => {
    const error = captureError(() =>
      loadPartnerConfig(withChange(demoConfig(), 'apps.ios.bundle_id', 'bad'), 'demo-autoszkola', '/x/y.json'),
    );
    expect(error).toBeInstanceOf(ConfigInvalid);
    expect(error.message).toContain('/x/y.json');
    expect(error.message).toContain('apps.ios.bundle_id');
  });

  it('parses the private key and drops the PEM', () => {
    const key = loadUnlockKey(demoKey(), 'test');
    expect(key.privateKey.asymmetricKeyType).toBe('ed25519');
    expect(key.key_id).toBe('snap4id-verifier-20261124-a1b2c3');
    expect(JSON.stringify(key)).not.toContain('PRIVATE KEY');
  });

  it('never puts key material or field values in an error message', () => {
    const broken = { key_id: 'a b', private_key_pem: ED_PEM.replace('-----END', '-----ENX'), extra: ED_PEM };
    const error = captureError(() => loadUnlockKey(broken, 'k.json'));
    expect(error.message).not.toContain(ED_PEM.split('\n')[1]);
    expect(error.message).not.toContain('a b');
  });
});

function captureError(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a throw');
}

describe('createMemoryConfigSource', () => {
  it('returns loaded documents, null when absent or the id is invalid, throws when invalid', async () => {
    const source = createMemoryConfigSource({
      'demo-autoszkola': { config: demoConfig(), key: demoKey() },
      'broken-one': { config: { ...demoConfig(), partner_id: 'broken-one', extra: 1 } },
    });
    expect((await source.getConfig('demo-autoszkola'))?.partner_id).toBe('demo-autoszkola');
    expect((await source.getUnlockKey('demo-autoszkola'))?.key_id).toBe(demoKey().key_id);
    expect(await source.getConfig('absent-one')).toBeNull();
    expect(await source.getUnlockKey('broken-one')).toBeNull();
    expect(await source.getConfig('__proto__')).toBeNull();
    expect(await source.getConfig('constructor')).toBeNull();
    await expect(source.getConfig('broken-one')).rejects.toBeInstanceOf(ConfigInvalid);
  });
});

describe('createFileConfigSource', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'pv-config-'));
    writeFileSync(join(dir, 'demo-autoszkola.config.json'), JSON.stringify(demoConfig()));
    writeFileSync(join(dir, 'demo-autoszkola.key.json'), JSON.stringify(demoKey()));
    writeFileSync(join(dir, 'bad-json.config.json'), `{ "partner_id": "bad-json", ${ED_PEM}`);
    writeFileSync(join(dir, 'bad-json.key.json'), `${ED_PEM}`);
    writeFileSync(
      join(dir, 'invalid-one.config.json'),
      JSON.stringify({ ...demoConfig(), partner_id: 'invalid-one', apps: {} }),
    );
    writeFileSync(join(dir, 'other-id.config.json'), JSON.stringify(demoConfig()));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reads <partner_id>.config.json and <partner_id>.key.json', async () => {
    const source = createFileConfigSource(dir);
    const config = await source.getConfig('demo-autoszkola');
    expect(config?.apps.android?.package_name).toBe('pl.snap4id.demo.autoszkola');
    expect(config?.playPublicKey).not.toBeNull();
    expect((await source.getUnlockKey('demo-autoszkola'))?.privateKey.asymmetricKeyType).toBe('ed25519');
  });

  it('missing file ⇒ null', async () => {
    const source = createFileConfigSource(dir);
    expect(await source.getConfig('nobody-here')).toBeNull();
    expect(await source.getUnlockKey('invalid-one')).toBeNull();
  });

  it('invalid file ⇒ ConfigInvalid naming the path, without quoting the file', async () => {
    const source = createFileConfigSource(dir);
    for (const [id, method] of [
      ['invalid-one', 'getConfig'],
      ['bad-json', 'getConfig'],
      ['bad-json', 'getUnlockKey'],
      ['other-id', 'getConfig'],
    ] as const) {
      const error = await source[method](id).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error, `${id} ${method}`).toBeInstanceOf(ConfigInvalid);
      expect(error?.message).toContain(join(dir, `${id}.`));
      expect(error?.message).not.toContain('PRIVATE KEY');
      expect(error?.message).not.toContain(ED_PEM.split('\n')[1]);
    }
  });

  it('never builds a path from an invalid partner id', async () => {
    writeFileSync(join(dir, '..', 'pv-escape.config.json'), JSON.stringify(demoConfig()));
    const source = createFileConfigSource(dir);
    for (const id of ['../pv-escape', '..', 'a/b', 'A-B', '']) {
      expect(await source.getConfig(id), id).toBeNull();
      expect(await source.getUnlockKey(id), id).toBeNull();
    }
    rmSync(join(dir, '..', 'pv-escape.config.json'));
  });

  it('passes other I/O errors through (not a miss)', async () => {
    if (process.getuid?.() === 0) return; // root reads anything
    const locked = mkdtempSync(join(tmpdir(), 'pv-locked-'));
    writeFileSync(join(locked, 'demo-autoszkola.config.json'), JSON.stringify(demoConfig()));
    chmodSync(join(locked, 'demo-autoszkola.config.json'), 0o000);
    try {
      await expect(createFileConfigSource(locked).getConfig('demo-autoszkola')).rejects.toMatchObject({
        code: 'EACCES',
      });
    } finally {
      rmSync(locked, { recursive: true, force: true });
    }
  });
});

describe('withCache', () => {
  function countingSource(): PartnerConfigSource & { calls: { config: number; key: number }; fail: boolean } {
    const inner = createMemoryConfigSource({ 'demo-autoszkola': { config: demoConfig(), key: demoKey() } });
    const state = {
      calls: { config: 0, key: 0 },
      fail: false,
      async getConfig(id: string) {
        state.calls.config++;
        if (state.fail) throw new Error('backend down');
        return inner.getConfig(id);
      },
      async getUnlockKey(id: string) {
        state.calls.key++;
        if (state.fail) throw new Error('backend down');
        return inner.getUnlockKey(id);
      },
    };
    return state;
  }

  it('reuses answers for the TTL (default 60 s), misses included', async () => {
    let now = 1_000_000;
    const source = countingSource();
    const cached = withCache(source, { now: () => now });
    await cached.getConfig('demo-autoszkola');
    await cached.getConfig('nobody-here');
    now += 59_999;
    await cached.getConfig('demo-autoszkola');
    expect(await cached.getConfig('nobody-here')).toBeNull();
    expect(source.calls.config).toBe(2);
    now += 1;
    await cached.getConfig('demo-autoszkola');
    await cached.getConfig('nobody-here');
    expect(source.calls.config).toBe(4);
  });

  it('honours ttlMs', async () => {
    let now = 0;
    const source = countingSource();
    const cached = withCache(source, { ttlMs: 10, now: () => now });
    await cached.getUnlockKey('demo-autoszkola');
    now = 9;
    await cached.getUnlockKey('demo-autoszkola');
    now = 10;
    await cached.getUnlockKey('demo-autoszkola');
    expect(source.calls.key).toBe(2);
  });

  it('invalidateKey forces the next key read, and leaves the configuration cached', async () => {
    const source = countingSource();
    const cached = withCache(source, { now: () => 0 });
    await cached.getConfig('demo-autoszkola');
    await cached.getUnlockKey('demo-autoszkola');
    cached.invalidateKey('demo-autoszkola');
    await cached.getUnlockKey('demo-autoszkola');
    await cached.getConfig('demo-autoszkola');
    expect(source.calls).toEqual({ config: 1, key: 2 });
  });

  it('does not cache failures', async () => {
    const source = countingSource();
    const cached = withCache(source, { now: () => 0 });
    source.fail = true;
    await expect(cached.getConfig('demo-autoszkola')).rejects.toThrow('backend down');
    source.fail = false;
    expect((await cached.getConfig('demo-autoszkola'))?.partner_id).toBe('demo-autoszkola');
    expect(source.calls.config).toBe(2);
  });

  it('shares one source call between concurrent reads', async () => {
    const source = countingSource();
    const cached = withCache(source, { now: () => 0 });
    const results = await Promise.all([cached.getConfig('demo-autoszkola'), cached.getConfig('demo-autoszkola')]);
    expect(results[0]).toBe(results[1]);
    expect(source.calls.config).toBe(1);
  });

  it('uses Date.now by default', async () => {
    vi.useFakeTimers();
    try {
      const source = countingSource();
      const cached = withCache(source);
      await cached.getConfig('demo-autoszkola');
      vi.advanceTimersByTime(60_000);
      await cached.getConfig('demo-autoszkola');
      expect(source.calls.config).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
