import {
  DoneScreen,
  Platform,
  TrustMode,
  type DoneScreen as DoneScreenType,
  type Platform as PlatformType,
  type TrustMode as TrustModeType,
} from '@snap4id-sdk/embed-protocol';
import type { KeyLabel, KeyLookup, KeyResolver, PartnerKey } from '@snap4id-sdk/embed-protocol/node';

/** The store product every partner of the table sells, for every platform. */
export const TEST_PRODUCT_ID = 'dev.snap4id.test.photo';

export const PartnerStatus = { active: 'active', inactive: 'inactive' } as const;
export type PartnerStatus = (typeof PartnerStatus)[keyof typeof PartnerStatus];

/** A partner of the built-in table: the config subset plus its status. */
export interface Partner {
  partnerId: string;
  displayName: string;
  document: string;
  locale: string;
  doneScreen: DoneScreenType;
  trustMode: TrustModeType;
  status: PartnerStatus;
  /** Store product id per host platform. */
  products: Record<PlatformType, string>;
  /** Where `job.paid` is POSTed; none ⇒ no webhook. Not part of the public embed config. */
  webhookUrl?: string;
}

export type PartnerTable = Readonly<Record<string, Partner>>;

const testProducts = (): Record<PlatformType, string> => ({
  [Platform.ios]: TEST_PRODUCT_ID,
  [Platform.android]: TEST_PRODUCT_ID,
  [Platform.test]: TEST_PRODUCT_ID,
});

/** The built-in table: `test-verifier` (verifier mode), `test-backend` (backend mode). Anything else is unknown. */
export const DEFAULT_PARTNERS: PartnerTable = Object.freeze({
  'test-verifier': {
    partnerId: 'test-verifier',
    displayName: 'Test app (verifier mode)',
    document: 'us-pass',
    locale: 'en-us',
    doneScreen: DoneScreen.photo,
    trustMode: TrustMode.verifier,
    status: PartnerStatus.active,
    products: testProducts(),
  },
  'test-backend': {
    partnerId: 'test-backend',
    displayName: 'Test app (backend mode)',
    document: 'us-pass',
    locale: 'en-us',
    doneScreen: DoneScreen.photo,
    trustMode: TrustMode.backend,
    status: PartnerStatus.active,
    products: testProducts(),
  },
});

export function findPartner(partners: PartnerTable, partnerId: string): Partner | undefined {
  return Object.prototype.hasOwnProperty.call(partners, partnerId) ? partners[partnerId] : undefined;
}

/** True when `productId` is the partner's product for `platform`; `test` accepts any configured product. */
export function isPartnerProduct(partner: Partner, platform: PlatformType, productId: string): boolean {
  if (platform === Platform.test) return Object.values(partner.products).includes(productId);
  return partner.products[platform] === productId;
}

/** The C§2.2 public embed config subset (snake case, as served). */
export function embedConfigOf(partner: Partner, verifierUrl: string) {
  return {
    partner_id: partner.partnerId,
    display_name: partner.displayName,
    document: partner.document,
    locale: partner.locale,
    done_screen: partner.doneScreen,
    trust_mode: partner.trustMode,
    verifier_url: verifierUrl,
    theme: {},
    products: { ...partner.products },
  };
}

/** A public key registered for every partner of the table. */
export interface RegisteredKey {
  keyId: string;
  publicKeyPem: string;
  label: KeyLabel;
}

/**
 * The default key registry: every partner of the table has the given keys (the test `partner` and
 * `snap4id-verifier` public keys), all active. An inactive partner answers `inactive` before any key lookup.
 */
export function keyRegistry(partners: PartnerTable, keys: readonly RegisteredKey[]): KeyResolver {
  return (partnerId, keyId) => {
    const partner = findPartner(partners, partnerId);
    let lookup: KeyLookup;
    if (!partner) lookup = { partner: 'unknown' };
    else if (partner.status !== PartnerStatus.active) lookup = { partner: 'inactive' };
    else {
      const registered = keys.find((k) => k.keyId === keyId);
      const key: PartnerKey | undefined = registered
        ? { partnerId, publicKeyPem: registered.publicKeyPem, status: 'active', label: registered.label }
        : undefined;
      lookup = { partner: 'active', key };
    }
    return Promise.resolve(lookup);
  };
}
