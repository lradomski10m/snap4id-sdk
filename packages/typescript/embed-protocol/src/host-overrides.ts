import { z } from 'zod';

/**
 * Host overrides in the host `hello`: the partner owns both
 * its embed config and its app, so its app may restyle and re-word the page for one session.
 *
 * - `theme`: partner-theme tokens (dotted token path → value), the same whitelist and value format as the
 *   partner embed config's `theme`. The catalogue is the page's (Snap4ID's partner-theme catalogue), so the protocol
 *   fixes only the shape; the page validates leniently exactly like the config theme (unknown keys dropped, an invalid
 *   theme ignored) and merges it over the config theme, host winning per key.
 * - `copy`: a whitelisted set of user-facing texts (`HOST_COPY_IDS`), each a plain-text string per lowercase
 *   locale. The ids are stable protocol ids, not the page's i18n paths. The page shows the value for its session
 *   locale (exact, then the language alone), else its own text; values are rendered as text (never HTML / markdown,
 *   never interpolated).
 *
 * Both are cosmetic, so neither may break the handshake: the hello's wire schema accepts any object for `copy` and
 * ignores a `theme` / `copy` of the wrong shape (absent after parsing) instead of rejecting the hello. Per-entry
 * validation of `copy` is `parseHostCopy` (lenient: the bad entries are dropped and reported, the rest kept).
 */

/** Longest theme token path / value accepted on the wire (the catalogue's are far shorter). */
export const HOST_THEME_MAX_CHARS = 64;

/** Theme overrides: token path → value. Values are validated by the page against its partner-theme catalogue. */
export const HostThemeSchema = z.record(
  z.string().min(1).max(HOST_THEME_MAX_CHARS),
  z.string().max(HOST_THEME_MAX_CHARS),
);
export type HostTheme = z.infer<typeof HostThemeSchema>;

/**
 * The copy ids a host may override, with the longest value each accepts (characters, after trimming). Where each is
 * shown is documented in contracts/protocol-1.0.md ("Host overrides"). Adding an id is a minor (additive) change.
 */
export const HOST_COPY_MAX_LENGTH = {
  /** The capture step's title (`stepChanged.title` of step `capture`: the host's header). */
  'capture.title': 60,
  /** The done step's title (`stepChanged.title` of step `done`). */
  'done.title': 60,
  /** The payment step's order button (opens the host's store purchase). */
  'payment.order': 40,
  /** The "Back to app" button of the done and returning screens. */
  backToApp: 40,
  /** Done mode `none`: the returning screen's title and message. */
  'returning.title': 80,
  'returning.message': 240,
  /** The partner's embed config is unavailable (shown once the host's hello arrived). */
  'unavailable.title': 80,
  'unavailable.message': 240,
} as const;

export type HostCopyId = keyof typeof HOST_COPY_MAX_LENGTH;
export const HOST_COPY_IDS = Object.keys(HOST_COPY_MAX_LENGTH) as readonly HostCopyId[];

export function isHostCopyId(value: string): value is HostCopyId {
  return Object.prototype.hasOwnProperty.call(HOST_COPY_MAX_LENGTH, value);
}

/** Lowercase locale keys, as the page's locales (`en-us`, `pl`). */
export const HOST_COPY_LOCALE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/;
/** Locales per copy id. */
export const HOST_COPY_MAX_LOCALES = 16;

/** C0 / C1 controls (incl. newlines) and bidi embedding / override / isolate controls: never plain one-line text. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARS = /[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/;

/** One plain-text value: trimmed, non-empty, at most `max` characters, no control characters. */
export function plainTextSchema(max: number) {
  return z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !FORBIDDEN_CHARS.test(s), 'control characters are not allowed');
}

const localizedText = (max: number) =>
  z
    .record(
      z.string().regex(HOST_COPY_LOCALE_PATTERN, 'locale must be lowercase, e.g. "pl" or "en-us"'),
      plainTextSchema(max),
    )
    .refine((r) => Object.keys(r).length <= HOST_COPY_MAX_LOCALES, `at most ${HOST_COPY_MAX_LOCALES} locales`);

/** The documented, strict form of `hello.copy` (exported as `schema/common/host-copy.schema.json`). */
export const HostCopySchema = z.strictObject(
  Object.fromEntries(HOST_COPY_IDS.map((id) => [id, localizedText(HOST_COPY_MAX_LENGTH[id]).optional()])) as {
    [K in HostCopyId]: z.ZodOptional<ReturnType<typeof localizedText>>;
  },
);

/** Text per lowercase locale. */
export type LocalizedText = Readonly<Record<string, string>>;
/** Host copy overrides (valid entries only). */
export type HostCopy = Partial<Record<HostCopyId, LocalizedText>>;

export const HostCopyIssueCode = {
  notObject: 'not_object',
  unknownId: 'unknown_id',
  badLocale: 'bad_locale',
  tooManyLocales: 'too_many_locales',
  notString: 'not_string',
  empty: 'empty',
  tooLong: 'too_long',
  controlChars: 'control_chars',
} as const;
export type HostCopyIssueCode = (typeof HostCopyIssueCode)[keyof typeof HostCopyIssueCode];

export interface HostCopyIssue {
  code: HostCopyIssueCode;
  /** The copy id (absent when `copy` itself is not an object). */
  id?: string;
  locale?: string;
}

export interface HostCopyResult {
  copy: HostCopy;
  issues: HostCopyIssue[];
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Lenient validation of an untrusted `hello.copy`: keeps every valid (id, locale) value (trimmed) and reports each
 * dropped one. Never throws. Absent (`undefined`) is no copy and no issue.
 */
export function parseHostCopy(input: unknown): HostCopyResult {
  const copy: HostCopy = {};
  const issues: HostCopyIssue[] = [];
  if (input === undefined) return { copy, issues };
  if (!isPlainObject(input)) return { copy, issues: [{ code: HostCopyIssueCode.notObject }] };
  for (const [id, texts] of Object.entries(input)) {
    if (!isHostCopyId(id)) {
      issues.push({ code: HostCopyIssueCode.unknownId, id });
      continue;
    }
    if (!isPlainObject(texts)) {
      issues.push({ code: HostCopyIssueCode.notObject, id });
      continue;
    }
    const kept: Record<string, string> = {};
    let count = 0;
    for (const [locale, value] of Object.entries(texts)) {
      const issue = valueIssue(locale, value, HOST_COPY_MAX_LENGTH[id]);
      if (issue) {
        issues.push({ code: issue, id, locale });
        continue;
      }
      if (count >= HOST_COPY_MAX_LOCALES) {
        issues.push({ code: HostCopyIssueCode.tooManyLocales, id, locale });
        continue;
      }
      kept[locale] = (value as string).trim();
      count += 1;
    }
    if (count > 0) copy[id] = kept;
  }
  return { copy, issues };
}

function valueIssue(locale: string, value: unknown, max: number): HostCopyIssueCode | null {
  if (!HOST_COPY_LOCALE_PATTERN.test(locale)) return HostCopyIssueCode.badLocale;
  if (typeof value !== 'string') return HostCopyIssueCode.notString;
  const text = value.trim();
  if (text.length === 0) return HostCopyIssueCode.empty;
  if (text.length > max) return HostCopyIssueCode.tooLong;
  if (FORBIDDEN_CHARS.test(text)) return HostCopyIssueCode.controlChars;
  return null;
}

/**
 * The override for `id` in `locale` (lowercase): the exact locale, then its language alone (`en-us` → `en`), else
 * undefined (the page keeps its own text; never another language).
 */
export function hostCopyText(copy: HostCopy | undefined, id: HostCopyId, locale: string): string | undefined {
  const texts = copy?.[id];
  if (!texts) return undefined;
  const lower = locale.toLowerCase();
  return texts[lower] ?? texts[lower.split('-')[0] as string];
}

/** The `hello.theme` wire field: a theme of the wrong shape is ignored (absent), never a rejected hello. */
export const HelloThemeField = HostThemeSchema.optional()
  .catch(undefined)
  .describe(
    'Partner-theme overrides: token path → value, the partner config theme format; merged over the partner config theme, host wins per key. Validated by the page (unknown keys dropped, an invalid theme ignored). A value of the wrong shape is ignored.',
  );

/** The `hello.copy` wire field: any object (validated per entry by `parseHostCopy`); a non-object is ignored. */
export const HelloCopyField = z
  .record(z.string(), z.unknown())
  .optional()
  .catch(undefined)
  .describe(
    'Copy overrides: copy id → { lowercase locale: plain text }; ids and limits in common/host-copy.schema.json. Invalid entries are dropped by the page, the rest applied.',
  );
