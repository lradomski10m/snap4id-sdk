import { describe, expect, it } from 'vitest';
import {
  createHostToWeb,
  HOST_COPY_IDS,
  HOST_COPY_MAX_LENGTH,
  HOST_COPY_MAX_LOCALES,
  HostCopyIssueCode,
  HostCopySchema,
  hostCopyText,
  HostToWeb,
  parseHostCopy,
  parseHostToWeb,
  PROTOCOL_VERSION,
} from '../src';
import { envelopeJson as env } from './helpers';

const base = { protocolVersion: '1.0', platform: 'ios', appVersion: '1.0.0' };
const helloPayload = (extra: object) => {
  const result = parseHostToWeb(env(HostToWeb.hello, { ...base, ...extra }));
  if (!result.ok) throw new Error(result.error);
  return result.message.payload as Record<string, unknown>;
};

describe('hello.theme', () => {
  it('carries a token map unchanged', () => {
    const theme = { base: 'dark', 'color.accent.primary': '#A855F7', 'color.future.token': '#000000' };
    expect(helloPayload({ theme }).theme).toEqual(theme);
  });
  it('ignores a theme of the wrong shape instead of rejecting the hello', () => {
    for (const theme of ['red', 42, ['#fff'], { 'color.accent.primary': 3 }, { k: 'x'.repeat(65) }, null]) {
      const payload = helloPayload({ theme, doneScreen: 'photo' });
      expect(payload.theme).toBeUndefined();
      expect(payload.doneScreen).toBe('photo');
    }
  });
  it('is absent when not sent', () => {
    expect(helloPayload({}).theme).toBeUndefined();
  });
});

describe('hello.copy', () => {
  it('passes any object through to the page (validated per entry by parseHostCopy)', () => {
    const copy = { 'payment.order': { pl: 'Kup w Auto' }, 'future.id': { pl: 'x' } };
    expect(helloPayload({ copy }).copy).toEqual(copy);
  });
  it('ignores a copy that is not an object instead of rejecting the hello', () => {
    for (const copy of ['Buy', 1, ['a'], null]) expect(helloPayload({ copy }).copy).toBeUndefined();
  });
  it('round-trips a created hello with theme and copy', () => {
    const hello = createHostToWeb(HostToWeb.hello, {
      protocolVersion: PROTOCOL_VERSION,
      platform: 'test',
      appVersion: '1',
      theme: { 'color.accent.primary': '#a855f7' },
      copy: { backToApp: { 'en-us': 'Back to Auto' } },
    });
    expect(parseHostToWeb(JSON.stringify(hello))).toMatchObject({ ok: true, message: { payload: hello.payload } });
  });
});

describe('copy ids', () => {
  it('is the documented short list (stable protocol ids)', () => {
    expect(HOST_COPY_IDS).toEqual([
      'capture.title',
      'done.title',
      'payment.order',
      'backToApp',
      'returning.title',
      'returning.message',
      'unavailable.title',
      'unavailable.message',
    ]);
  });
});

describe('parseHostCopy', () => {
  it('keeps valid entries (trimmed) and drops invalid ones, each reported', () => {
    const { copy, issues } = parseHostCopy({
      'payment.order': { pl: '  Kup w Auto  ', 'en-us': 'Buy in Auto', EN: 'Upper', de: 3, fr: '   ' },
      backToApp: { pl: 'x'.repeat(HOST_COPY_MAX_LENGTH.backToApp + 1) },
      'returning.title': { pl: 'Line\nbreak', 'en-us': 'Bidi ‮ override', de: 'Zurück' },
      'embed:payment.order': { pl: 'raw i18n path' },
      'done.title': 'Done',
    });
    expect(copy).toEqual({
      'payment.order': { pl: 'Kup w Auto', 'en-us': 'Buy in Auto' },
      'returning.title': { de: 'Zurück' },
    });
    expect(issues).toEqual([
      { code: HostCopyIssueCode.badLocale, id: 'payment.order', locale: 'EN' },
      { code: HostCopyIssueCode.notString, id: 'payment.order', locale: 'de' },
      { code: HostCopyIssueCode.empty, id: 'payment.order', locale: 'fr' },
      { code: HostCopyIssueCode.tooLong, id: 'backToApp', locale: 'pl' },
      { code: HostCopyIssueCode.controlChars, id: 'returning.title', locale: 'pl' },
      { code: HostCopyIssueCode.controlChars, id: 'returning.title', locale: 'en-us' },
      { code: HostCopyIssueCode.unknownId, id: 'embed:payment.order' },
      { code: HostCopyIssueCode.notObject, id: 'done.title' },
    ]);
  });
  it('keeps markup-looking text as is: it is plain text, rendered as text by the page', () => {
    const xss = '<img src=x onerror=alert(1)> **bold** {{app}} $t(embed:backToApp)';
    expect(parseHostCopy({ 'capture.title': { pl: xss.slice(0, 60) } }).copy).toEqual({
      'capture.title': { pl: xss.slice(0, 60).trim() },
    });
  });
  it('caps the locales per id', () => {
    const texts = Object.fromEntries(
      Array.from({ length: HOST_COPY_MAX_LOCALES + 2 }, (_, i) => [`l${String.fromCharCode(97 + i)}`, 'x']),
    );
    const { copy, issues } = parseHostCopy({ backToApp: texts });
    expect(Object.keys(copy.backToApp ?? {})).toHaveLength(HOST_COPY_MAX_LOCALES);
    expect(issues.filter((i) => i.code === HostCopyIssueCode.tooManyLocales)).toHaveLength(2);
  });
  it('treats absent as nothing and a non-object as one issue; never throws', () => {
    expect(parseHostCopy(undefined)).toEqual({ copy: {}, issues: [] });
    for (const input of [null, 'x', 1, []]) {
      expect(parseHostCopy(input)).toEqual({ copy: {}, issues: [{ code: HostCopyIssueCode.notObject }] });
    }
  });
  it('agrees with the strict documented schema on a valid copy', () => {
    const valid = { 'unavailable.title': { pl: 'Usługa niedostępna' }, 'capture.title': { 'en-us': 'Add photo' } };
    expect(HostCopySchema.safeParse(valid).success).toBe(true);
    expect(parseHostCopy(valid)).toEqual({ copy: valid, issues: [] });
    expect(HostCopySchema.safeParse({ ...valid, other: { pl: 'x' } }).success).toBe(false);
  });
});

describe('hostCopyText', () => {
  const copy = { 'payment.order': { pl: 'Kup', en: 'Buy', 'en-gb': 'Purchase' } };
  it('picks the exact locale, then the language alone, else nothing (never another language)', () => {
    expect(hostCopyText(copy, 'payment.order', 'pl')).toBe('Kup');
    expect(hostCopyText(copy, 'payment.order', 'en-GB')).toBe('Purchase');
    expect(hostCopyText(copy, 'payment.order', 'en-us')).toBe('Buy');
    expect(hostCopyText(copy, 'payment.order', 'de')).toBeUndefined();
    expect(hostCopyText(copy, 'backToApp', 'pl')).toBeUndefined();
    expect(hostCopyText(undefined, 'backToApp', 'pl')).toBeUndefined();
  });
});
