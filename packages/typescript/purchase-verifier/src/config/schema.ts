/**
 * The formats this package owns: the partner configuration and the unlock key
 * record. Both are strict at every level (an unknown field makes the document invalid) and are exported as JSON Schema
 * (`scripts/export-schema.ts`). Key material is parsed into `KeyObject`s at load (`loadPartnerConfig`,
 * `loadUnlockKey`), so a broken key fails when the configuration is read, not on the first purchase.
 *
 * No error message produced here contains a field value: a configuration error may be logged, and the key record holds
 * a private key.
 */
import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { z } from 'zod';

/** A partner id (services `PARTNER_ID_RE`). Also the only input a secret name or a file name is derived from. */
export const PARTNER_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,31}$/;
/** An iOS bundle id or an Android package name. */
export const APP_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)+$/;
/** A store product id. */
export const PRODUCT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,149}$/;
/** A key id as core assigns it: 1..128 printable ASCII characters, space excluded (it travels in `x-key-id`). */
export const KEY_ID_PATTERN = /^[\x21-\x7e]{1,128}$/;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const PKCS8_PEM_PATTERN = /^-----BEGIN PRIVATE KEY-----\r?\n[\s\S]+\r?\n-----END PRIVATE KEY-----\s*$/;

export function isPartnerId(value: unknown): value is string {
  return typeof value === 'string' && PARTNER_ID_PATTERN.test(value);
}

/** Receipt environments after the environment mapping. */
export const RECEIPT_ENVIRONMENTS = ['production', 'sandbox', 'xcode', 'test'] as const;
export type ReceiptEnvironment = (typeof RECEIPT_ENVIRONMENTS)[number];

const unique = <T extends z.ZodArray<z.ZodType>>(schema: T): T =>
  schema
    .refine((values: unknown[]) => new Set(values).size === values.length, { message: 'items must be unique' })
    .meta({ uniqueItems: true }) as unknown as T;

const ProductIdsSchema = unique(z.array(z.string().regex(PRODUCT_ID_PATTERN)).min(1));

/** Parses Play Console's licensing key (base64 DER SPKI) into an RSA public key; null when it is anything else. */
export function parsePlayPublicKey(base64Der: string): KeyObject | null {
  if (!BASE64_PATTERN.test(base64Der) || base64Der.length === 0) return null;
  try {
    const key = createPublicKey({ key: Buffer.from(base64Der, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'rsa' ? key : null;
  } catch {
    return null;
  }
}

/** Parses an unencrypted PKCS #8 PEM Ed25519 private key; null when it is anything else. */
export function parseEd25519PrivateKey(pem: string): KeyObject | null {
  if (!PKCS8_PEM_PATTERN.test(pem)) return null;
  try {
    const key = createPrivateKey({ key: pem, format: 'pem' });
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch {
    return null;
  }
}

export const IosAppSchema = z.strictObject({
  bundle_id: z.string().regex(APP_ID_PATTERN),
  product_ids: ProductIdsSchema,
});

export const AndroidAppSchema = z.strictObject({
  package_name: z.string().regex(APP_ID_PATTERN),
  product_ids: ProductIdsSchema,
  play_public_key: z
    .string()
    .refine((value) => parsePlayPublicKey(value) !== null, { message: 'not a base64 DER (SPKI) RSA public key' })
    .meta({
      contentEncoding: 'base64',
      description: 'Base64 DER (SPKI) of the RSA licensing public key, as Play Console shows it.',
    }),
});

export const PartnerConfigSchema = z
  .strictObject({
    partner_id: z.string().regex(PARTNER_ID_PATTERN),
    apps: z
      .strictObject({ ios: IosAppSchema.optional(), android: AndroidAppSchema.optional() })
      .refine((apps) => apps.ios !== undefined || apps.android !== undefined, {
        message: 'at least one app (ios or android) is required',
      })
      .meta({ minProperties: 1 }),
    allowed_environments: unique(z.array(z.enum(RECEIPT_ENVIRONMENTS)).min(1)),
    sandbox_in_prod_until: z.iso
      .datetime({ offset: true })
      .optional()
      .meta({ description: 'Production deployments only: sandbox receipts are allowed until this instant.' }),
  })
  .meta({ description: 'Purchase verifier partner configuration.' });

export const UnlockKeyRecordSchema = z
  .strictObject({
    key_id: z.string().regex(KEY_ID_PATTERN),
    private_key_pem: z
      .string()
      .refine((value) => parseEd25519PrivateKey(value) !== null, {
        message: 'not an unencrypted PKCS #8 PEM Ed25519 private key',
      })
      .meta({ description: 'PKCS #8 PEM of an Ed25519 private key. Secret: never logged.' }),
  })
  .meta({ description: 'Purchase verifier unlock key record.' });

/** The configuration document as written. */
export type PartnerConfigRecord = z.infer<typeof PartnerConfigSchema>;
/** The key record document as written. */
export type UnlockKeyRecord = z.infer<typeof UnlockKeyRecordSchema>;

/** A loaded configuration: the document plus the parsed Play key (null without an Android app). */
export interface PartnerConfig extends PartnerConfigRecord {
  readonly playPublicKey: KeyObject | null;
}

/** A loaded key record: the key id plus the parsed private key. The PEM is not kept. */
export interface UnlockKey {
  readonly key_id: string;
  readonly privateKey: KeyObject;
}

/** A configuration or key record failed its format. `where` names the document (file path, secret name, …). */
export class ConfigInvalid extends Error {
  override readonly name = 'ConfigInvalid';
  constructor(
    readonly where: string,
    /** Field paths with a fixed message each, e.g. `apps.ios.bundle_id: Invalid string`. Never field values. */
    readonly problems: string[],
  ) {
    super(`${where}: ${problems.join('; ')}`);
  }
}

function problemsOf(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`);
}

/**
 * Parses JSON text without leaking it: `JSON.parse` error messages quote the input, which for a key record is a
 * private key.
 */
export function parseJsonQuietly(text: string, where: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ConfigInvalid(where, ['(root): not valid JSON']);
  }
}

/**
 * Validates a configuration document loaded for `partnerId` and parses its key. Throws `ConfigInvalid` naming `where`
 * and the failing field paths. Deployment rules (production: no `xcode` / `test`) are checked separately, by
 * `checkConfigForDeployment`, because the same document is valid or not depending on the deployment.
 */
export function loadPartnerConfig(raw: unknown, partnerId: string, where: string): PartnerConfig {
  const parsed = PartnerConfigSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigInvalid(where, problemsOf(parsed.error));
  if (parsed.data.partner_id !== partnerId) {
    throw new ConfigInvalid(where, ['partner_id: does not equal the partner id it was loaded for']);
  }
  const android = parsed.data.apps.android;
  const playPublicKey = android ? parsePlayPublicKey(android.play_public_key) : null;
  return Object.freeze({ ...parsed.data, playPublicKey });
}

/** Validates a key record and parses its private key. Throws `ConfigInvalid`; the message never holds key material. */
export function loadUnlockKey(raw: unknown, where: string): UnlockKey {
  const parsed = UnlockKeyRecordSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigInvalid(where, problemsOf(parsed.error));
  const privateKey = parseEd25519PrivateKey(parsed.data.private_key_pem);
  if (!privateKey) throw new ConfigInvalid(where, ['private_key_pem: not an Ed25519 private key']);
  return Object.freeze({ key_id: parsed.data.key_id, privateKey });
}
