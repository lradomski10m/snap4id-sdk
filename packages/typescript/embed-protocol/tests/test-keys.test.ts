import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TEST_KEY_FILES, TEST_KEY_IDS, ensureTestKeys, loadTestKeys, testKeysDir } from '../src/node';

let tmp: string;
const savedEnv = { k: process.env.SNAP4ID_EMBED_TEST_KEYS_DIR, l: process.env.SNAP4ID_LOCAL_DIR };

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'embed-keys-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
  for (const [name, v] of [
    ['SNAP4ID_EMBED_TEST_KEYS_DIR', savedEnv.k],
    ['SNAP4ID_LOCAL_DIR', savedEnv.l],
  ] as const) {
    if (v === undefined) delete process.env[name];
    else process.env[name] = v;
  }
});

describe('ensureTestKeys', () => {
  it('writes the services key layout with key ids', () => {
    const dir = join(tmp, 'k');
    const keys = ensureTestKeys(dir);
    for (const name of Object.values(TEST_KEY_FILES)) expect(statSync(join(dir, name)).isFile()).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'key-ids.json'), 'utf8'))).toEqual({
      partner: 'local-partner-1',
      'snap4id-verifier': 'local-verifier-1',
      webhook: 'local-webhook-1',
    });
    expect(keys.keyIds).toEqual(TEST_KEY_IDS);
    expect(keys.partner.privateKeyPem).toContain('BEGIN PRIVATE KEY');
    expect(keys.partner.publicKeyPem).toContain('BEGIN PUBLIC KEY');
    expect(keys.webhook.active).toBe('local-webhook-1');
  });

  it('keeps private files at mode 0600', () => {
    const dir = join(tmp, 'k');
    ensureTestKeys(dir);
    for (const name of [
      TEST_KEY_FILES.partnerPrivate,
      TEST_KEY_FILES.verifierPrivate,
      TEST_KEY_FILES.playPrivate,
      TEST_KEY_FILES.webhookKeyset,
    ]) {
      expect(statSync(join(dir, name)).mode & 0o777).toBe(0o600);
    }
  });

  it('generates working Ed25519 pairs and a Play RSA pair whose base64 DER matches the PEM', () => {
    const keys = ensureTestKeys(join(tmp, 'k'));
    const sig = sign(null, Buffer.from('x'), keys.partner.privateKeyPem);
    expect(verify(null, Buffer.from('x'), keys.partner.publicKeyPem, sig)).toBe(true);
    const wsig = sign(null, Buffer.from('x'), keys.webhook.privateKeyPem);
    expect(verify(null, Buffer.from('x'), keys.webhook.publicKeyPem, wsig)).toBe(true);
    const rsig = sign('sha256', Buffer.from('x'), keys.play.privateKeyPem);
    expect(verify('sha256', Buffer.from('x'), keys.play.publicKeyPem, rsig)).toBe(true);
    const der = Buffer.from(keys.play.publicKeyBase64Der, 'base64');
    expect(verify('sha256', Buffer.from('x'), { key: der, format: 'der', type: 'spki' }, rsig)).toBe(true);
  });

  it('is idempotent and never overwrites existing files', () => {
    const dir = join(tmp, 'k');
    const first = ensureTestKeys(dir);
    const before = Object.values(TEST_KEY_FILES).map((n) => readFileSync(join(dir, n), 'utf8'));
    const second = ensureTestKeys(dir);
    expect(Object.values(TEST_KEY_FILES).map((n) => readFileSync(join(dir, n), 'utf8'))).toEqual(before);
    expect(second.partner.privateKeyPem).toBe(first.partner.privateKeyPem);
  });

  it('creates only the missing files', () => {
    const dir = join(tmp, 'k');
    const first = ensureTestKeys(dir);
    unlinkSync(join(dir, TEST_KEY_FILES.webhookKeyset));
    unlinkSync(join(dir, TEST_KEY_FILES.playPublicBase64Der));
    const second = ensureTestKeys(dir);
    expect(second.partner.privateKeyPem).toBe(first.partner.privateKeyPem);
    expect(second.play.publicKeyBase64Der).toBe(first.play.publicKeyBase64Der);
    expect(second.webhook.privateKeyPem).not.toBe(first.webhook.privateKeyPem);
  });
});

describe('loadTestKeys', () => {
  it('reads a services-style directory as-is (copy of a generated layout)', () => {
    const src = join(tmp, 'services-like');
    const generated = ensureTestKeys(src);
    const copy = join(tmp, 'copy');
    cpSync(src, copy, { recursive: true });
    const loaded = loadTestKeys(copy);
    expect(loaded.partner.privateKeyPem).toBe(generated.partner.privateKeyPem);
    expect(loaded.verifier.keyId).toBe('local-verifier-1');
    expect(loaded.play.publicKeyBase64Der).toBe(generated.play.publicKeyBase64Der);
  });

  it('fails clearly on an incomplete layout', () => {
    const dir = join(tmp, 'k');
    ensureTestKeys(dir);
    unlinkSync(join(dir, TEST_KEY_FILES.verifierPublic));
    expect(() => loadTestKeys(dir)).toThrow(/incomplete test key directory.*snap4id-verifier\.ed25519\.public\.pem/);
  });

  it('fails clearly when the active webhook key is not in the keyset', () => {
    const dir = join(tmp, 'k');
    ensureTestKeys(dir);
    const { privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(
      join(dir, TEST_KEY_FILES.webhookKeyset),
      JSON.stringify({
        active: 'nope',
        keys: [{ key_id: 'x', private_key_pem: privateKey.export({ type: 'pkcs8', format: 'pem' }) }],
      }),
    );
    expect(() => loadTestKeys(dir)).toThrow(/active key nope/);
  });
});

describe('testKeysDir', () => {
  it('SNAP4ID_EMBED_TEST_KEYS_DIR wins over the local dir', () => {
    process.env.SNAP4ID_LOCAL_DIR = join(tmp, 'local');
    expect(testKeysDir()).toBe(join(tmp, 'local', 'test-keys'));
    process.env.SNAP4ID_EMBED_TEST_KEYS_DIR = join(tmp, 'explicit');
    expect(testKeysDir()).toBe(join(tmp, 'explicit'));
  });
});

describe('localDir', () => {
  it('is the .local folder of the nearest npm workspaces root when no repo-kit.json is above', async () => {
    delete process.env.SNAP4ID_LOCAL_DIR;
    const { mkdirSync } = await import('node:fs');
    const { localDir } = await import('../src/node');
    writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'sdk', workspaces: ['tools/*'] }));
    const workspace = join(tmp, 'tools', 'page');
    mkdirSync(workspace, { recursive: true });
    writeFileSync(join(workspace, 'package.json'), JSON.stringify({ name: 'page' }));
    expect(localDir(workspace)).toBe(join(tmp, '.local'));
  });
});
