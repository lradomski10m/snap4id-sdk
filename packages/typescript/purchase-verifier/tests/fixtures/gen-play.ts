/**
 * Google Play receipt fixtures, generated at test time; nothing is committed. A fresh RSA 2048 pair stands in
 * for the partner's Play licensing key; `signPlay` signs exactly like Play does (SHA1withRSA, PKCS #1 v1.5, base64 of
 * the signature over the UTF-8 bytes of the purchase data string).
 */
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { PlayReceipt } from '@snap4id-sdk/embed-protocol';

export interface PlayKeyPair {
  readonly publicKey: KeyObject;
  readonly privateKey: KeyObject;
  /** Base64 DER (SPKI) of the public key, as Play Console shows it (`apps.android.play_public_key`). */
  readonly publicKeyBase64: string;
}

export function generatePlayKeyPair(): PlayKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    publicKey,
    privateKey,
    publicKeyBase64: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  };
}

/** Fields of Play purchase data a fixture sets. `undefined` leaves a field out of the JSON. */
export interface PlayPurchaseFields {
  orderId?: string | undefined;
  packageName?: string | undefined;
  productId?: string | undefined;
  productIds?: string[] | undefined;
  purchaseTime?: number | undefined;
  purchaseState?: number | undefined;
  purchaseType?: number | undefined;
  purchaseToken?: string | undefined;
  obfuscatedProfileId?: string | undefined;
  acknowledged?: boolean | undefined;
  quantity?: number | undefined;
  [extra: string]: unknown;
}

export const PLAY_PACKAGE = 'pl.example.partner';
export const PLAY_PRODUCT = 'snap4id.photo.standard';
export const PAYMENT_REF = '0b5f6c1e-3a2d-4c8b-9e7f-1a2b3c4d5e6f';

/** A production purchase of `PLAY_PRODUCT` bound to `PAYMENT_REF`, the field order Play Billing writes. */
export function playPurchaseFields(overrides: PlayPurchaseFields = {}): PlayPurchaseFields {
  return {
    orderId: 'GPA.3345-1234-5678-90123',
    packageName: PLAY_PACKAGE,
    productId: PLAY_PRODUCT,
    purchaseTime: 1_764_000_000_000,
    purchaseState: 0,
    purchaseToken: 'opaque-token-' + 'a'.repeat(40),
    obfuscatedProfileId: PAYMENT_REF,
    quantity: 1,
    acknowledged: false,
    ...overrides,
  };
}

/** `originalJson` as Play writes it: compact JSON, absent (`undefined`) fields left out. */
export function buildOriginalJson(fields: PlayPurchaseFields): string {
  return JSON.stringify(fields);
}

/** Base64 SHA1withRSA signature over the exact UTF-8 bytes of `originalJson`. */
export function signPlay(originalJson: string, privateKey: KeyObject): string {
  return sign('RSA-SHA1', Buffer.from(originalJson, 'utf8'), privateKey).toString('base64');
}

/** A signed Play receipt for the purchase fields (defaults: `playPurchaseFields()`). */
export function playReceipt(privateKey: KeyObject, overrides: PlayPurchaseFields = {}): PlayReceipt {
  const originalJson = buildOriginalJson(playPurchaseFields(overrides));
  return { kind: 'play', originalJson, signature: signPlay(originalJson, privateKey) };
}
