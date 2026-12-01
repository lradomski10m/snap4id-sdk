/**
 * App Store fixtures: a test PKI shaped like Apple's (root → WWDR-like intermediate with marker
 * `1.2.840.113635.100.6.2.1` → receipt signing leaf with marker `1.2.840.113635.100.6.11.1`, all EC P-256) and an
 * ES256 compact-JWS signer for StoreKit 2 transaction payloads. Generated at test time with `@peculiar/x509` (a dev
 * dependency); nothing is committed. Tests pass the test root as `trustAnchors`.
 */
import './reflect-metadata';
import { webcrypto } from 'node:crypto';
import * as x509 from '@peculiar/x509';

// The package's lib has no DOM; WebCrypto types come from `node:crypto`.
type CryptoKey = webcrypto.CryptoKey;
type CryptoKeyPair = webcrypto.CryptoKeyPair;

x509.cryptoProvider.set(webcrypto as never);

const subtle = webcrypto.subtle;
const EC = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGNING = { name: 'ECDSA', hash: 'SHA-256' } as const;

export const LEAF_MARKER_OID = '1.2.840.113635.100.6.11.1';
export const INTERMEDIATE_MARKER_OID = '1.2.840.113635.100.6.2.1';

/** Fixed instants: the chain is valid 2024-01-01 … 2030-01-01; the default transaction is signed in between. */
export const NOT_BEFORE = new Date('2024-01-01T00:00:00Z');
export const NOT_AFTER = new Date('2030-01-01T00:00:00Z');
export const SIGNED_DATE = Date.parse('2026-11-20T12:00:00Z');

export const BUNDLE_ID = 'pl.example.host';
export const PRODUCT_ID = 'pl.example.host.snap4id.photo';
export const PAYMENT_REF = '3f2b8c1e-5d4a-4b6f-9c8e-1a2b3c4d5e6f';

export interface TestCertificate {
  readonly cert: x509.X509Certificate;
  readonly der: Uint8Array;
  readonly keys: CryptoKeyPair;
}

const generateKeys = (): Promise<CryptoKeyPair> =>
  subtle.generateKey(EC, true, ['sign', 'verify']) as Promise<CryptoKeyPair>;

let serial = 1;
const nextSerial = (): string => (serial++).toString(16).padStart(2, '0');

const toCertificate = (cert: x509.X509Certificate, keys: CryptoKeyPair): TestCertificate => ({
  cert,
  der: new Uint8Array(cert.rawData),
  keys,
});

/** A self-signed CA root named like Apple's. */
export async function createRoot(name = 'CN=Test Root CA - G3, OU=Test Certification Authority, O=Test, C=US') {
  const keys = await generateKeys();
  const cert = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: nextSerial(),
    name,
    notBefore: NOT_BEFORE,
    notAfter: NOT_AFTER,
    keys,
    signingAlgorithm: SIGNING,
    extensions: [
      new x509.BasicConstraintsExtension(true, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey),
    ],
  });
  return toCertificate(cert, keys);
}

export interface IssueOptions {
  readonly subject: string;
  readonly ca: boolean;
  readonly markerOid?: string | null | undefined;
  readonly notBefore?: Date | undefined;
  readonly notAfter?: Date | undefined;
}

/** A certificate issued and signed by `issuer`. */
export async function issue(issuer: TestCertificate, options: IssueOptions): Promise<TestCertificate> {
  const keys = await generateKeys();
  const extensions: x509.Extension[] = [
    new x509.BasicConstraintsExtension(options.ca, options.ca ? 0 : undefined, true),
    new x509.KeyUsagesExtension(
      options.ca ? x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign : x509.KeyUsageFlags.digitalSignature,
      true,
    ),
    await x509.SubjectKeyIdentifierExtension.create(keys.publicKey),
    await x509.AuthorityKeyIdentifierExtension.create(issuer.keys.publicKey),
  ];
  // Apple's markers carry an ASN.1 NULL.
  if (options.markerOid) extensions.push(new x509.Extension(options.markerOid, false, new Uint8Array([0x05, 0x00])));
  const cert = await x509.X509CertificateGenerator.create({
    serialNumber: nextSerial(),
    subject: options.subject,
    issuer: issuer.cert.subject,
    notBefore: options.notBefore ?? NOT_BEFORE,
    notAfter: options.notAfter ?? NOT_AFTER,
    publicKey: keys.publicKey,
    signingKey: issuer.keys.privateKey,
    signingAlgorithm: SIGNING,
    extensions,
  });
  return toCertificate(cert, keys);
}

export interface ChainOptions {
  readonly root?: TestCertificate;
  readonly leafMarker?: boolean;
  readonly intermediateMarker?: boolean;
  readonly leafCa?: boolean;
  readonly leafNotBefore?: Date;
  readonly leafNotAfter?: Date;
}

export interface TestChain {
  readonly root: TestCertificate;
  readonly intermediate: TestCertificate;
  readonly leaf: TestCertificate;
}

/** Root (given or new) → intermediate → leaf, markers on by default. */
export async function createChain(options: ChainOptions = {}): Promise<TestChain> {
  const root = options.root ?? (await createRoot());
  const intermediate = await issue(root, {
    subject: 'CN=Test Worldwide Developer Relations CA, OU=G6, O=Test, C=US',
    ca: true,
    markerOid: options.intermediateMarker === false ? null : INTERMEDIATE_MARKER_OID,
  });
  const leaf = await issue(intermediate, {
    subject: 'CN=Test ECC Mac App Store and iTunes Store Receipt Signing, O=Test, C=US',
    ca: options.leafCa ?? false,
    markerOid: options.leafMarker === false ? null : LEAF_MARKER_OID,
    notBefore: options.leafNotBefore,
    notAfter: options.leafNotAfter,
  });
  return { root, intermediate, leaf };
}

/** Xcode StoreKit testing style: one self-signed, non-Apple certificate in `x5c`. */
export async function createXcodeLeaf(): Promise<TestCertificate> {
  const keys = await generateKeys();
  const cert = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: nextSerial(),
    name: 'CN=StoreKit Testing in Xcode',
    notBefore: NOT_BEFORE,
    notAfter: NOT_AFTER,
    keys,
    signingAlgorithm: SIGNING,
  });
  return toCertificate(cert, keys);
}

/** The fields a test may set; `undefined` removes the field from the payload. */
export interface TransactionOverrides {
  environment?: unknown;
  bundleId?: unknown;
  productId?: unknown;
  appAccountToken?: unknown;
  transactionId?: unknown;
  originalTransactionId?: unknown;
  price?: unknown;
  currency?: unknown;
  signedDate?: unknown;
  revocationDate?: unknown;
  [field: string]: unknown;
}

/** A StoreKit 2 signed transaction payload (`JWSTransactionDecodedPayload` shape) with overrides applied. */
export function transactionPayload(overrides: TransactionOverrides = {}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    transactionId: '2000000812345678',
    originalTransactionId: '2000000812345678',
    bundleId: BUNDLE_ID,
    productId: PRODUCT_ID,
    purchaseDate: SIGNED_DATE - 1_000,
    originalPurchaseDate: SIGNED_DATE - 1_000,
    quantity: 1,
    type: 'Consumable',
    appAccountToken: PAYMENT_REF,
    inAppOwnershipType: 'PURCHASED',
    signedDate: SIGNED_DATE,
    environment: 'Sandbox',
    transactionReason: 'PURCHASE',
    storefront: 'POL',
    storefrontId: '143478',
    price: 19990,
    currency: 'PLN',
  };
  for (const [field, value] of Object.entries(overrides)) {
    if (value === undefined) delete payload[field];
    else payload[field] = value;
  }
  return payload;
}

const b64url = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString('base64url');
const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

export interface SignOptions {
  /** Signs with this key (default: the leaf's private key). */
  readonly signer: CryptoKey;
  /** The `x5c` certificates, leaf first. */
  readonly x5c: readonly Uint8Array[];
  /** Header fields to set or (with `undefined`) remove; default header `{ alg: 'ES256', x5c }`. */
  readonly header?: Record<string, unknown> | undefined;
}

/** An ES256 compact JWS over the JSON of `payload` (raw `r || s` signature, as WebCrypto produces it). */
export async function signJws(payload: Record<string, unknown>, options: SignOptions): Promise<string> {
  const header: Record<string, unknown> = { alg: 'ES256', x5c: options.x5c.map(b64) };
  for (const [field, value] of Object.entries(options.header ?? {})) {
    if (value === undefined) delete header[field];
    else header[field] = value;
  }
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = new Uint8Array(await subtle.sign(SIGNING, options.signer, Buffer.from(signingInput, 'ascii')));
  return `${signingInput}.${b64url(signature)}`;
}

/** Replaces the payload segment of a signed JWS, keeping its header and signature. */
export function tamperPayload(jws: string, payload: Record<string, unknown>): string {
  const [header, , signature] = jws.split('.');
  return `${header}.${b64url(JSON.stringify(payload))}.${signature}`;
}

export interface IosFixtures {
  /** The trust anchors tests pass (the test root's DER). */
  readonly anchors: readonly Uint8Array[];
  readonly chain: TestChain;
  /** A JWS signed by the valid test chain. */
  sign(overrides?: TransactionOverrides, header?: Record<string, unknown>): Promise<string>;
  /** Every chain / JWS variant the verifier must refuse, signed over `overrides`' payload. */
  variants(overrides?: TransactionOverrides): Promise<Record<IosVariant, string>>;
  /** A JWS signed Xcode style (self-signed leaf only). */
  signXcode(overrides?: TransactionOverrides, x5cExtra?: readonly Uint8Array[]): Promise<string>;
}

export type IosVariant =
  | 'wrongRoot'
  | 'missingLeafOid'
  | 'missingIntermediateOid'
  | 'expiredLeafAtSignedDate'
  | 'notYetValidLeafAtSignedDate'
  | 'leafIsCa'
  | 'twoCertificates'
  | 'fourCertificates'
  | 'algEs384'
  | 'algNone'
  | 'tamperedPayload'
  | 'xcodeSelfSigned'
  | 'signedByIntermediate'
  | 'swappedOrder';

/** The test PKI plus a signer. One call per test file (key generation is the slow part). */
export async function createIosFixtures(): Promise<IosFixtures> {
  const chain = await createChain();
  const anchors = [chain.root.der];
  const x5cOf = (c: TestChain) => [c.leaf.der, c.intermediate.der, c.root.der];
  const sign = (overrides: TransactionOverrides = {}, header?: Record<string, unknown>) =>
    signJws(transactionPayload(overrides), { signer: chain.leaf.keys.privateKey, x5c: x5cOf(chain), header });
  const signWith = (c: TestChain, overrides: TransactionOverrides) =>
    signJws(transactionPayload(overrides), { signer: c.leaf.keys.privateKey, x5c: x5cOf(c) });
  const xcodeLeaf = await createXcodeLeaf();
  const signXcode = (overrides: TransactionOverrides = {}, x5cExtra: readonly Uint8Array[] = []) =>
    signJws(transactionPayload({ environment: 'Xcode', ...overrides }), {
      signer: xcodeLeaf.keys.privateKey,
      x5c: [xcodeLeaf.der, ...x5cExtra],
    });

  async function variants(overrides: TransactionOverrides = {}): Promise<Record<IosVariant, string>> {
    const wrongRoot = await createChain();
    const signedDate = typeof overrides.signedDate === 'number' ? overrides.signedDate : SIGNED_DATE;
    const valid = await sign(overrides);
    const extra = await createRoot('CN=Extra');
    return {
      wrongRoot: await signWith(wrongRoot, overrides),
      missingLeafOid: await signWith(await createChain({ root: chain.root, leafMarker: false }), overrides),
      missingIntermediateOid: await signWith(
        await createChain({ root: chain.root, intermediateMarker: false }),
        overrides,
      ),
      expiredLeafAtSignedDate: await signWith(
        await createChain({
          root: chain.root,
          leafNotBefore: NOT_BEFORE,
          // X.509 times have one-second resolution.
          leafNotAfter: new Date(signedDate - 1_000),
        }),
        overrides,
      ),
      notYetValidLeafAtSignedDate: await signWith(
        await createChain({ root: chain.root, leafNotBefore: new Date(signedDate + 1_000) }),
        overrides,
      ),
      leafIsCa: await signWith(await createChain({ root: chain.root, leafCa: true }), overrides),
      twoCertificates: await signJws(transactionPayload(overrides), {
        signer: chain.leaf.keys.privateKey,
        x5c: [chain.leaf.der, chain.intermediate.der],
      }),
      fourCertificates: await signJws(transactionPayload(overrides), {
        signer: chain.leaf.keys.privateKey,
        x5c: [chain.leaf.der, chain.intermediate.der, chain.root.der, extra.der],
      }),
      algEs384: await sign(overrides, { alg: 'ES384' }),
      algNone: await sign(overrides, { alg: 'none' }),
      tamperedPayload: tamperPayload(valid, transactionPayload({ ...overrides, productId: 'other.product' })),
      xcodeSelfSigned: await signXcode({ environment: 'Sandbox', ...overrides }),
      // The intermediate's key signs the JWS: chain fine, signature not by the leaf.
      signedByIntermediate: await signJws(transactionPayload(overrides), {
        signer: chain.intermediate.keys.privateKey,
        x5c: x5cOf(chain),
      }),
      swappedOrder: await signJws(transactionPayload(overrides), {
        signer: chain.leaf.keys.privateKey,
        x5c: [chain.intermediate.der, chain.leaf.der, chain.root.der],
      }),
    };
  }

  return { anchors, chain, sign, variants, signXcode };
}
