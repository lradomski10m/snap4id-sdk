import {
  DoneScreen,
  Platform,
  TrustMode,
  WebPayment,
  type DoneScreen as DoneScreenType,
  type AppPlatform,
  type TrustMode as TrustModeType,
  type WebPayment as WebPaymentType,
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
  /** Apps only: a partner with a website alone has neither this nor products. */
  trustMode?: TrustModeType;
  status: PartnerStatus;
  /** Store product id per host platform. */
  products?: Record<AppPlatform, string>;
  /** Websites: the origins that may embed the page, and who is paid. */
  web?: { allowedOrigins: readonly string[]; payment: WebPaymentType };
  /** The fake's way to play a browser that App Check cannot verify. */
  failsVerification?: boolean;
  /** Where `job.paid` is POSTed; none ⇒ no webhook. Not part of the public embed config. */
  webhookUrl?: string;
}

export type PartnerTable = Readonly<Record<string, Partner>>;

const testProducts = (): Record<AppPlatform, string> => ({
  [Platform.ios]: TEST_PRODUCT_ID,
  [Platform.android]: TEST_PRODUCT_ID,
  [Platform.test]: TEST_PRODUCT_ID,
});

/** The sites that may embed the web test partners unless `FAKE_SNAP4ID_WEB_ORIGINS` names others. */
export const DEFAULT_WEB_ORIGINS: readonly string[] = ['http', 'https'].flatMap((scheme) =>
  ['127.0.0.1', 'localhost'].flatMap((host) => [8013, 8014].map((port) => `${scheme}://${host}:${port}`)),
);

/** A comma-separated list of origins, as the browser writes them (`https://portal.example`, no path, no slash). */
export function parseWebOrigins(list: string): string[] {
  const origins = list
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const wrong = origins.filter((origin) => !URL.canParse(origin) || new URL(origin).origin !== origin);
  if (origins.length === 0 || wrong.length > 0) {
    throw new Error(`not a list of origins (like http://127.0.0.1:8013): ${wrong.join(', ') || '(empty)'}`);
  }
  return origins;
}

const appPartner = (partnerId: string, displayName: string, trustMode: TrustModeType): Partner => ({
  partnerId,
  displayName,
  document: 'us-pass',
  locale: 'en-us',
  doneScreen: DoneScreen.photo,
  trustMode,
  status: PartnerStatus.active,
  products: testProducts(),
});

const webPartner = (
  partnerId: string,
  displayName: string,
  payment: WebPaymentType,
  allowedOrigins: readonly string[],
): Partner => ({
  partnerId,
  displayName,
  document: 'us-pass',
  locale: 'en-us',
  doneScreen: DoneScreen.all,
  status: PartnerStatus.active,
  web: { allowedOrigins, payment },
});

/** The built-in partners; anything else is unknown. */
export function defaultPartners(webOrigins: readonly string[] = DEFAULT_WEB_ORIGINS): PartnerTable {
  const table = [
    appPartner('test-verifier', 'Test app (verifier mode)', TrustMode.verifier),
    appPartner('test-backend', 'Test app (backend mode)', TrustMode.backend),
    webPartner('test-web-partner', 'Test website (the site unlocks)', WebPayment.partner, webOrigins),
    webPartner('test-web-snap4id', 'Test website (the user pays)', WebPayment.snap4id, webOrigins),
    webPartner('test-web-other-site', 'Test website (another site)', WebPayment.partner, ['https://other.example']),
    {
      ...webPartner('test-web-unverified', 'Test website (browser not verified)', WebPayment.partner, webOrigins),
      failsVerification: true,
    },
  ];
  return Object.freeze(Object.fromEntries(table.map((partner) => [partner.partnerId, partner])));
}

export const DEFAULT_PARTNERS: PartnerTable = defaultPartners();

export function findPartner(partners: PartnerTable, partnerId: string): Partner | undefined {
  return Object.prototype.hasOwnProperty.call(partners, partnerId) ? partners[partnerId] : undefined;
}

/** True when `productId` is the partner's product for `platform`; `test` accepts any configured product. */
export function isPartnerProduct(partner: Partner, platform: AppPlatform, productId: string): boolean {
  if (platform === Platform.test) return Object.values(partner.products ?? {}).includes(productId);
  return partner.products?.[platform] === productId;
}

/** The public embed config (snake case, as served): an allow-list, never the whole record. */
export function embedConfigOf(partner: Partner, verifierUrl: string) {
  return {
    partner_id: partner.partnerId,
    display_name: partner.displayName,
    document: partner.document,
    locale: partner.locale,
    done_screen: partner.doneScreen,
    ...(partner.trustMode ? { trust_mode: partner.trustMode, verifier_url: verifierUrl } : {}),
    theme: {},
    products: { ...partner.products },
    ...(partner.web ? { web: { allowed_origins: [...partner.web.allowedOrigins], payment: partner.web.payment } } : {}),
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
