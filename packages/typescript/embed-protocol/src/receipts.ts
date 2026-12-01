import { z } from 'zod';
import { isUuidV4 } from './job-id';

/**
 * Proof of a host purchase, as the host hands it to the purchase verifier (verifier trust mode) or to its own backend
 * (backend trust mode). Every receipt is bound to exactly one payment attempt: the host sets the store's binding field
 * to the payment ref from `purchase.request` (`storeBinding`), and the store carries it back inside the purchase.
 *
 * This module only reads receipts. It never verifies a signature; that is the verifier's (or the backend's) job.
 */
export const ReceiptKind = { fake: 'fake', appStore: 'app-store', play: 'play' } as const;
export type ReceiptKind = (typeof ReceiptKind)[keyof typeof ReceiptKind];

/**
 * A receipt produced by a fake store (test hosts, tests). `accountToken` is the payment ref. Accepted only by test
 * deployments, never by production Snap4ID.
 */
export const FakeReceiptSchema = z.object({
  kind: z.literal(ReceiptKind.fake),
  testOnly: z.literal(true),
  transactionId: z.string().min(1),
  productId: z.string().min(1),
  accountToken: z.string().min(1),
  purchasedAt: z.string().min(1),
});

/** A StoreKit 2 signed transaction (compact JWS), as the store SDK returns it. Binding token: `appAccountToken`. */
export const AppStoreReceiptSchema = z.object({
  kind: z.literal(ReceiptKind.appStore),
  jws: z.string().regex(/^[\w-]+\.[\w-]+\.[\w-]*$/, 'not a compact JWS'),
});

/**
 * A Google Play purchase, as Play Billing returns it: the purchase data JSON verbatim (`originalJson`, the exact bytes
 * the signature covers) and its base64 signature. Binding token: `obfuscatedProfileId` inside `originalJson`.
 */
export const PlayReceiptSchema = z.object({
  kind: z.literal(ReceiptKind.play),
  originalJson: z.string().min(1),
  signature: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/, 'not a base64 signature'),
});

export const ReceiptSchema = z.discriminatedUnion('kind', [
  FakeReceiptSchema,
  AppStoreReceiptSchema,
  PlayReceiptSchema,
]);

export type FakeReceipt = z.infer<typeof FakeReceiptSchema>;
export type AppStoreReceipt = z.infer<typeof AppStoreReceiptSchema>;
export type PlayReceipt = z.infer<typeof PlayReceiptSchema>;
export type Receipt = z.infer<typeof ReceiptSchema>;

/** What a receipt says about its purchase, independent of the store. */
export interface ReceiptBinding {
  /** Store transaction id. Play: `orderId`, else `purchaseToken` (test and promo purchases may lack an order id). */
  transactionId: string;
  productId: string;
  /** The payment ref the host bound into the purchase, lower-cased; null when the purchase carries none. */
  bindingToken: string | null;
}

/** Fields of a StoreKit 2 JWS transaction payload this contract reads. Decoded only, never verified here. */
export const AppStoreTransactionSchema = z
  .object({
    transactionId: z.union([z.string().min(1), z.number()]).transform(String),
    productId: z.string().min(1),
    appAccountToken: z.string().optional(),
    bundleId: z.string().optional(),
  })
  .loose();
export type AppStoreTransaction = z.infer<typeof AppStoreTransactionSchema>;

/**
 * Fields of Play purchase data (`originalJson`) this contract reads. Decoded only, never verified here. Play Billing
 * writes `productId` for a single-product purchase; newer payloads may list `productIds` instead, of which exactly one
 * is accepted here (a host buys one product per payment ref).
 */
export const PlayPurchaseSchema = z
  .object({
    orderId: z.string().optional(),
    purchaseToken: z.string().min(1),
    productId: z.string().min(1).optional(),
    productIds: z.array(z.string().min(1)).optional(),
    packageName: z.string().optional(),
    purchaseState: z.number().optional(),
    obfuscatedProfileId: z.string().optional(),
  })
  .loose()
  .transform((purchase, ctx) => {
    const productId =
      purchase.productId ?? (purchase.productIds?.length === 1 ? (purchase.productIds[0] as string) : undefined);
    if (productId === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Play purchase names no single product' });
      return z.NEVER;
    }
    return { ...purchase, productId };
  });
export type PlayPurchase = z.infer<typeof PlayPurchaseSchema>;

function base64UrlDecode(segment: string): string {
  const base64 = segment
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(segment.length / 4) * 4, '=');
  const binary = globalThis.atob(base64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/** Decodes (does not verify) the payload of a StoreKit 2 JWS. Throws on undecodable data. */
export function decodeAppStoreTransaction(jws: string): AppStoreTransaction {
  const payload = jws.split('.')[1];
  if (!payload) throw new Error('JWS has no payload');
  return AppStoreTransactionSchema.parse(JSON.parse(base64UrlDecode(payload)));
}

/** Decodes (does not verify) Play purchase data. Throws on undecodable data. */
export function decodePlayPurchase(originalJson: string): PlayPurchase {
  return PlayPurchaseSchema.parse(JSON.parse(originalJson));
}

const normalizeToken = (token: string | undefined): string | null => (token ? token.toLowerCase() : null);

/** Reads a receipt's transaction, product and binding token. Throws on undecodable data. */
export function receiptBinding(receipt: Receipt): ReceiptBinding {
  switch (receipt.kind) {
    case ReceiptKind.fake:
      return {
        transactionId: receipt.transactionId,
        productId: receipt.productId,
        bindingToken: normalizeToken(receipt.accountToken),
      };
    case ReceiptKind.appStore: {
      const transaction = decodeAppStoreTransaction(receipt.jws);
      return {
        transactionId: transaction.transactionId,
        productId: transaction.productId,
        bindingToken: normalizeToken(transaction.appAccountToken),
      };
    }
    case ReceiptKind.play: {
      const purchase = decodePlayPurchase(receipt.originalJson);
      return {
        transactionId: purchase.orderId || purchase.purchaseToken,
        productId: purchase.productId,
        bindingToken: normalizeToken(purchase.obfuscatedProfileId),
      };
    }
  }
}

/**
 * True when the receipt is bound to this payment ref: its binding token equals the ref, case-insensitively (StoreKit
 * hands the token back in upper case on some SDK paths). False, never a throw, for an invalid ref (not a lower-case
 * UUID v4), a receipt without a binding token, or a receipt whose data cannot be decoded.
 */
export function isReceiptBoundTo(receipt: Receipt, paymentRef: string): boolean {
  if (!isUuidV4(paymentRef)) return false;
  try {
    const { bindingToken } = receiptBinding(receipt);
    return bindingToken === paymentRef;
  } catch {
    return false;
  }
}
