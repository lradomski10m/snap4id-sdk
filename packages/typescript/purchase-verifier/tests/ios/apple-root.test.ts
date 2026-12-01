/**
 * The pinned Apple root: the committed certificate is Apple Root CA - G3 by its published SHA-256
 * fingerprint, the library constant equals the file, and a recorded sandbox transaction's real `x5c` chains to it.
 */
import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APPLE_ROOT_CA_G3, APPLE_ROOT_CA_G3_SHA256 } from '../../src/ios/apple-root';
import {
  APPLE_INTERMEDIATE_MARKER_OID,
  APPLE_LEAF_MARKER_OID,
  checkAppleChain,
  isChainValidAt,
} from '../../src/ios/chain';
import { certificateExtensionOids } from '../../src/ios/der';
import { parseSignedTransaction } from '../../src/ios/verify';
import { appStoreEnvironment } from '../../src/policy/environment';

/**
 * Apple's published SHA-256 fingerprint of Apple Root CA - G3 (apple.com/certificateauthority), written out here
 * independently of the constant in `src/ios/apple-root.ts`.
 */
const PUBLISHED_SHA256 =
  '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79';

const certFile = readFileSync(fileURLToPath(new URL('../../certs/AppleRootCA-G3.cer', import.meta.url)));
const sandboxShape = JSON.parse(
  readFileSync(fileURLToPath(new URL('../fixtures/ios/sandbox-shape.json', import.meta.url)), 'utf8'),
) as { header: { alg: string; x5c: string[] }; payload: Record<string, unknown> };

describe('Apple Root CA - G3', () => {
  it('certs/AppleRootCA-G3.cer has Apple’s published SHA-256 fingerprint', () => {
    const fingerprint = new X509Certificate(certFile).fingerprint256;
    expect(fingerprint).toBe(PUBLISHED_SHA256);
    expect(createHash('sha256').update(certFile).digest('hex')).toBe(PUBLISHED_SHA256.replaceAll(':', '').toLowerCase());
  });

  it('is the self-signed Apple root CA', () => {
    const root = new X509Certificate(certFile);
    expect(root.subject).toContain('CN=Apple Root CA - G3');
    expect(root.issuer).toBe(root.subject);
    expect(root.ca).toBe(true);
    expect(root.verify(root.publicKey)).toBe(true);
  });

  it('the library constant and its pinned fingerprint equal the committed file', () => {
    expect(Buffer.from(APPLE_ROOT_CA_G3).equals(certFile)).toBe(true);
    expect(APPLE_ROOT_CA_G3_SHA256).toBe(PUBLISHED_SHA256.replaceAll(':', '').toLowerCase());
  });

  it('changing the exported copy does not change the library’s anchor', () => {
    const copy = APPLE_ROOT_CA_G3;
    const saved = copy[10] as number;
    copy[10] = saved ^ 0xff;
    try {
      const at = new Date(sandboxShape.payload.signedDate as number);
      const chain = checkAppleChain(sandboxShape.header.x5c, [certFile]);
      expect(chain && isChainValidAt(chain, at)).toBe(true);
    } finally {
      copy[10] = saved;
    }
  });
});

describe('recorded sandbox shape (real Apple x5c, redacted payload)', () => {
  it('chains to the real root with Apple’s marker extensions, valid at its signed date', () => {
    expect(sandboxShape.header.alg).toBe('ES256');
    const chain = checkAppleChain(sandboxShape.header.x5c, [APPLE_ROOT_CA_G3]);
    expect(chain).not.toBeNull();
    expect(certificateExtensionOids(chain!.leaf.raw)).toContain(APPLE_LEAF_MARKER_OID);
    expect(certificateExtensionOids(chain!.intermediate.raw)).toContain(APPLE_INTERMEDIATE_MARKER_OID);
    expect(chain!.root.raw.equals(certFile)).toBe(true);
    const signedAt = new Date(sandboxShape.payload.signedDate as number);
    expect(isChainValidAt(chain!, signedAt)).toBe(true);
    // The 2022 leaf has since expired: judged "now", the same chain would fail.
    expect(isChainValidAt(chain!, new Date('2026-11-25T00:00:00Z'))).toBe(false);
  });

  it('does not chain to any other anchor', () => {
    expect(checkAppleChain(sandboxShape.header.x5c, [])).toBeNull();
    expect(checkAppleChain(sandboxShape.header.x5c, [Buffer.from(sandboxShape.header.x5c[1]!, 'base64')])).toBeNull();
  });

  it('its payload parses as a signed transaction (signature not checked: redacted)', () => {
    const transaction = parseSignedTransaction(sandboxShape.payload);
    expect(transaction).not.toBeNull();
    expect(transaction!.transactionId).toMatch(/^\d+$/);
    expect(appStoreEnvironment(transaction!.environment)).toBe('sandbox');
  });
});
