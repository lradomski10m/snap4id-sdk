/**
 * The types a partner meets in the script's API, as plain declarations, so that its published `.d.ts` files don't pull
 * in Zod. The schemas stay the source: `tests/web-host.test.ts` fails when one of these differs from its schema's type.
 */

/** Theme overrides: token path → value, the format of the partner config's theme. Unknown tokens are dropped. */
export type HostTheme = Record<string, string>;

/** The texts a partner may replace. */
export type HostCopyId =
  | 'capture.title'
  | 'done.title'
  | 'payment.order'
  | 'backToApp'
  | 'returning.title'
  | 'returning.message'
  | 'unavailable.title'
  | 'unavailable.message';

/** Text overrides: id → `{ lowercase locale: plain text }`, e.g. `{ 'payment.order': { pl: 'Pobierz zdjęcie' } }`. */
export type HostCopy = Partial<Record<HostCopyId, Readonly<Record<string, string>>>>;

/** One file of a paid photo. */
export interface Artifact {
  code: string;
  title: string;
  mimeType: string;
  filename: string;
  /** A signed link, valid until `expiresAt`. */
  url: string;
  /** ISO 8601. */
  expiresAt: string;
}
