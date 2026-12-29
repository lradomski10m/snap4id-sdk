#!/usr/bin/env node
// Generates every docs artefact that has a machine-readable source, so it cannot drift from it:
//   - src/versions.json                        package versions + protocol version (shown on every page)
//   - src/generated/shim.json                  the bridge transport shim per native stack (native-app guides)
//   - src/openapi/partner-api.json             the public Partner API OpenAPI document (rendered by starlight-openapi
//                                              under /reference/partner-api/)
//   - reference/bridge-protocol/messages.mdx   one section per bridge message, from embed-protocol schema/
//   - reference/errors.md                      every error code: bridge, component, verifier, Partner API
//
//   node scripts/generate-reference.mjs           write the files
//   node scripts/generate-reference.mjs --check   exit 1 when a file is missing or stale (run by `npm test`)
//
// Works in both layouts: this repository (packages/<name>/) and the public SDK (packages/typescript/<name>/). Only
// public text is emitted: no `servers` other than production, no `x-snap4id-*` extensions or provenance fields
// (`vectors`, `spec`), no internal decision numbers. Every example is validated against its schema, and every message,
// field and error code needs a partner-facing note (the run fails otherwise), so nothing ships undocumented.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { COMPONENT_ERROR_NOTES, ERROR_NOTES, PARTNER_API_NOTES, VERIFIER_NOTES } from './reference-notes/errors.mjs';
import { FORMATS, MESSAGE_DOCS, WEB_MESSAGE_DOCS } from './reference-notes/messages.mjs';
import { ERRORS_PL, FORMATS_PL, MESSAGE_DOCS_PL, WEB_MESSAGE_DOCS_PL } from './reference-notes/pl.mjs';
import { sourceHash } from '../src/i18n.mjs';
import { CODE_SAMPLES, TAGS } from './reference-notes/partner-api.mjs';

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(site, '..');
const docs = join(site, 'src/content/docs');
const PACKAGES = ['app-embed', 'embed-protocol', 'partner-api', 'purchase-verifier', 'web-embed'];

function packageDir(name) {
  for (const candidate of [join(root, 'packages', name), join(root, 'packages', 'typescript', name)]) {
    if (existsSync(join(candidate, 'package.json'))) return candidate;
  }
  throw new Error(`package ${name} not found under packages/ or packages/typescript/`);
}

function contractFile(name) {
  // The SDK export rewrites the services' folder away; both spellings are tried.
  for (const candidate of [join(root, 'contracts/' + name), join(root, 'contracts', name)]) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`contract ${name} not found under contracts/`);
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const fail = (message) => {
  throw new Error(message);
};

// Internal decision / assumption numbers ("", "A5") and internal jargon never reach the public text.
const cleanText = (text = '') =>
  text
    .replace(/\s*\((?:D|A)\d+(?:\s*[/,]\s*(?:D|A)\d+)*\)/g, '')
    .replace(/(?:,|;)\s*(?:D|A)\d+(?:\s*[/,]\s*(?:D|A)\d+)*(?=\))/g, '')
    .replace(/\s*\(kill switch exempt\)/gi, '')
    .replace(/\(?see `x-snap4id-(?:request|webhook)-signing`\)?/g, '(see the signing section of the overview)')
    .replace(/\s+/g, ' ')
    .trim();

const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const code = (text) => '`' + String(text).replace(/\|/g, '\\|') + '`';

// --- a small JSON Schema validator (the subset the protocol schemas use), for the examples ----------------------

function validate(schema, value, path = '$') {
  const errors = [];
  const check = (cond, msg) => cond || (errors.push(`${path}: ${msg}`), false);
  if (schema === undefined || schema === true) return errors;
  if (schema.const !== undefined)
    check(JSON.stringify(value) === JSON.stringify(schema.const), `not ${JSON.stringify(schema.const)}`);
  if (schema.enum) check(schema.enum.includes(value), `not one of ${schema.enum.join(', ')}`);
  const union = schema.oneOf ?? schema.anyOf;
  if (union) {
    const passing = union.filter((s) => validate(s, value, path).length === 0).length;
    check(schema.oneOf ? passing === 1 : passing >= 1, `matches ${passing} variants`);
  }
  const types = schema.type ? [schema.type].flat() : [];
  if (types.length) {
    const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    const ok = types.some((t) => t === actual || (t === 'integer' && Number.isInteger(value)));
    if (!check(ok, `type ${actual}, expected ${types.join('|')}`)) return errors;
  }
  if (typeof value === 'string') {
    if (schema.pattern) check(new RegExp(schema.pattern, 'u').test(value), `does not match ${schema.pattern}`);
    if (schema.minLength !== undefined)
      check([...value].length >= schema.minLength, `shorter than ${schema.minLength}`);
    if (schema.maxLength !== undefined) check([...value].length <= schema.maxLength, `longer than ${schema.maxLength}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined) check(value >= schema.minimum, `below ${schema.minimum}`);
    if (schema.maximum !== undefined) check(value <= schema.maximum, `above ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined) check(value.length >= schema.minItems, `fewer than ${schema.minItems} items`);
    value.forEach((item, i) => errors.push(...validate(schema.items, item, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const name of schema.required ?? []) check(name in value, `missing ${name}`);
    for (const [name, item] of Object.entries(value)) {
      if (schema.propertyNames) errors.push(...validate(schema.propertyNames, name, `${path} key ${name}`));
      if (schema.properties?.[name]) errors.push(...validate(schema.properties[name], item, `${path}.${name}`));
      else if (typeof schema.additionalProperties === 'object')
        errors.push(...validate(schema.additionalProperties, item, `${path}.${name}`));
      else if (schema.additionalProperties === false) check(false, `unknown key ${name}`);
    }
  }
  return errors;
}

// --- schema → field rows -----------------------------------------------------------------------------------------

// A pattern the docs know by name prints as that name (listed in the formats table) instead of the raw regex.
function formatName(schema) {
  for (const [name, format] of Object.entries(FORMATS)) if (format.patterns.includes(schema.pattern)) return name;
  return null;
}

function typeOf(schema) {
  if (!schema || typeof schema !== 'object') return 'any';
  if (schema.const !== undefined) return code(JSON.stringify(schema.const));
  if (schema.enum) return schema.enum.map((v) => code(JSON.stringify(v))).join(' \\| ');
  const union = schema.anyOf ?? schema.oneOf;
  if (union) {
    const kinds = union.map((v) => v.properties?.kind?.const).filter(Boolean);
    return kinds.length === union.length
      ? `object, \`kind\` one of ${kinds.map((k) => code(JSON.stringify(k))).join(', ')}`
      : union.map(typeOf).join(' or ');
  }
  const type = Array.isArray(schema.type) ? schema.type.join(' or ') : (schema.type ?? 'any');
  if (type === 'array') return `array of ${typeOf(schema.items)}${schema.minItems ? ` (≥ ${schema.minItems})` : ''}`;
  if (type === 'object' && typeof schema.additionalProperties === 'object' && !schema.properties) return 'map';
  if (schema.format === 'date-time') return 'string (date-time)';
  const known = schema.pattern && formatName(schema);
  if (known) return `string (${known})`;
  const facts = [];
  if (schema.format === 'date-time') facts.push('date-time');
  else if (schema.format === 'uri') facts.push('URL');
  else if (schema.pattern) facts.push(`pattern ${code(schema.pattern)}`);
  if (schema.minLength === 1 && schema.maxLength === undefined) facts.push('non-empty');
  else if (schema.minLength > 0) facts.push(`min ${schema.minLength}`);
  if (schema.maxLength !== undefined) facts.push(`≤ ${schema.maxLength} chars`);
  if (schema.minimum !== undefined) facts.push(`≥ ${schema.minimum}`);
  return facts.length ? `${type} (${facts.join(', ')})` : type;
}

// One row per property, nested objects flattened as dotted paths; map values as `name.*`.
function rows(schema, prefix = '') {
  const out = [];
  const required = new Set(schema?.required ?? []);
  for (const [name, prop] of Object.entries(schema?.properties ?? {})) {
    const path = prefix + name;
    const isMap = prop.type === 'object' && typeof prop.additionalProperties === 'object' && !prop.properties;
    const nested = prop.type === 'object' && prop.properties && Object.keys(prop.properties).length > 0;
    out.push({ path, type: nested ? 'object' : typeOf(prop), required: required.has(name) });
    if (nested) out.push(...rows(prop, path + '.'));
    if (isMap && prop.additionalProperties.properties) out.push(...rows(prop.additionalProperties, path + '.*.'));
    if (prop.type === 'array' && prop.items?.properties) out.push(...rows(prop.items, path + '[].'));
  }
  return out;
}

const frontmatter = (title, description, documents, extra = []) =>
  [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    `documents: [${documents.join(', ')}]`,
    ...extra,
    '---',
    '',
  ].join('\n');

const generatedNote = (source, mdx) => {
  const text = `GENERATED by docs-site/scripts/generate-reference.mjs from ${source}. Do not edit; run \`npm run --workspace docs-site generate\`.`;
  return (mdx ? `{/* ${text} */}` : `<!-- ${text} -->`) + '\n';
};

// --- versions --------------------------------------------------------------------------------------------------

function versions() {
  const packages = Object.fromEntries(PACKAGES.map((n) => [n, readJson(join(packageDir(n), 'package.json')).version]));
  const constants = readFileSync(join(packageDir('embed-protocol'), 'src/constants.ts'), 'utf8');
  const protocol = constants.match(/PROTOCOL_VERSION\s*=\s*'([^']+)'/)?.[1];
  if (!protocol) fail('PROTOCOL_VERSION not found in embed-protocol src/constants.ts');
  return JSON.stringify({ protocol, packages }, null, 2) + '\n';
}

// --- transport shim --------------------------------------------------------------------------------------------

async function shim() {
  // shim.ts has no imports; Node strips its types.
  const mod = await import(pathToFileURL(join(packageDir('embed-protocol'), 'src/shim.ts')).href);
  const out = {
    ios: mod.hostShimSource('window.webkit.messageHandlers.snap4idHost.postMessage(json)'),
    android: mod.hostShimSource('snap4idHost.postMessage(json)'),
    reactNative: mod.hostShimSource(),
    deliverExample: mod.deliverScript('{"v":1,"id":"5f0c…","type":"back","payload":{}}'),
    globals: { host: mod.SHIM_GLOBAL, page: mod.PAGE_GLOBAL },
  };
  return JSON.stringify(out, null, 2) + '\n';
}

// --- page text per locale (structure only; per-message and per-code notes live in scripts/reference-notes/) -------

const TEXT = {
  en: {
    prefix: '',
    yes: 'yes',
    no: 'no',
    fieldHead: '| Field | Type | Required | Description |',
    messagesTitle: 'Bridge messages',
    messagesDescription:
      'Every message of the host bridge protocol: what it means, its fields and a complete example envelope.',
    messagesIntro: (p) => [
      `Each message travels in the [envelope](${p}/reference/bridge-protocol/#envelope) \`{ v: 1, id, type, payload, replyTo? }\`;`,
      'the tables describe `payload`. Receivers drop unknown payload keys, never reject them. The',
      `[React Native component](${p}/integrate/react-native/) sends and answers all of these for you; a`,
      `[native host](${p}/integrate/native-app/) handles them itself. The JSON Schemas ship in \`@snap4id-sdk/embed-protocol\``,
      'under `schema/`.',
    ],
    directions: {
      'page-to-host': { heading: 'Page → host', intro: 'Sent by the Snap4ID page to your app.' },
      'host-to-page': {
        heading: 'Host → page',
        intro: 'Sent by your app to the page (the React Native component sends them for you).',
      },
    },
    noFields: 'No fields: the payload is `{}`.',
    web: (p) => [
      '## Website',
      '',
      `On your website the Snap4ID page runs in an iframe, and the [\`v1.js\` script or the React component](${p}/integrate/web/)`,
      'is the host: they send and read everything below, so you write none of it. The page and the script first exchange three',
      'plain objects, then the same envelopes as above, always between exact origins.',
      '',
      '`job.created`, `job.completed`, `stepChanged`, `canGoBack`, `close`, `error`, `back` and `consent.changed` are the',
      'same as above. `price.result`, `artifact.save` and `artifact.share` are not used. These are new or different:',
    ],
    webGroups: { frames: 'Handshake', 'page-to-host': 'Page → script', 'host-to-page': 'Script → page' },
    receipts: ['## Receipts', '', 'The `receipt` of a successful `purchase.result`, discriminated on `kind`.'],
    formats: ['## Formats', '', 'Named string formats used in the tables above.', '', '| Format | Rule | Example |'],
    errorsTitle: 'Error codes',
    errorsDescription:
      'Every error code a partner integration can see (bridge, component, purchase verifier, Partner API) and what to do.',
    errorsIntro: [
      '**In an app:** `onError` of the React Native component (or `error` messages on a native bridge) gets the bridge and',
      'component codes. A server that checks purchases sees those of the purchase verifier and the Partner API.',
      '',
      '**On a website:** the script\u2019s own codes are in [the web script](/integrate/web/reference/#errors). It passes on',
      'the codes that the page sends in the [bridge `error` message](#bridge-error-message), and your server sees those of',
      'the [Partner API](#partner-api).',
      '',
      'A **fatal** code ends the session.',
    ],
    bridgeHead: [
      '## Bridge `error` message',
      '',
      'Payload `{ code, fatal, message?, paymentRef? }`, in either direction. `fatal` is fixed per code; `message` is for',
      'logs only; `paymentRef` comes only with `duplicate_purchase`. On a fatal code the component calls',
      "`onClose({ reason: 'fatal' })`.",
      '',
      '| Code | Fatal | Sent by | Meaning | What to do |',
    ],
    page: 'page',
    host: 'host',
    additive:
      'Codes are additive: a new code is a minor protocol version. Treat an unknown non-fatal code as a log line.',
    componentHead: [
      '## Component `onError`',
      '',
      '`@snap4id-sdk/app-embed` reports the bridge codes above plus its own (never sent over the bridge). `onError` gets',
      '`{ code, fatal, message?, paymentRef?, jobId?, transactionId? }`.',
      '',
      '| Code | Fatal | Meaning | What to do |',
    ],
    verifierHead: (p) => [
      '## Purchase verifier',
      '',
      `Snap4ID’s verifier (and our [ready-made verifier server](${p}/set-up-payments/our-verifier-server/))`,
      'answers `{ "error": { "code" } }`. The page reports a final refusal as `unlock_rejected` and `already_paid` as',
      '`duplicate_purchase`; retried answers are retried by the page.',
      '',
      '| Code | HTTP | Retried | Meaning |',
    ],
    partnerHead: [
      '## Partner API',
      '',
      'Answers `{ "error": { "code" } }`. `@snap4id-sdk/partner-api` throws one typed error per code',
      '(`isPartnerApiError(e, code)`), with `error.requestId` for support; the rows marked *client* are raised by the client',
      'itself.',
      '',
      '| Code | HTTP | What to do |',
    ],
    client: '*client*',
  },
  pl: {
    prefix: '/pl',
    yes: 'tak',
    no: 'nie',
    fieldHead: '| Pole | Typ | Wymagane | Opis |',
    messagesTitle: 'Wiadomości mostka',
    messagesDescription: 'Każda wiadomość protokołu mostka hosta: znaczenie, pola i kompletny przykład koperty.',
    messagesIntro: (p) => [
      `Każda wiadomość podróżuje w [kopercie](${p}/reference/bridge-protocol/#koperta) \`{ v: 1, id, type, payload, replyTo? }\`;`,
      'tabele opisują `payload`. Odbiorca pomija nieznane klucze, nigdy ich nie odrzuca.',
      `[Komponent React Native](${p}/integrate/react-native/) wysyła i obsługuje wszystkie te wiadomości za Państwa;`,
      `[host natywny](${p}/integrate/native-app/) obsługuje je samodzielnie. Schematy JSON są dostarczane w`,
      '`@snap4id-sdk/embed-protocol` w katalogu `schema/`.',
    ],
    directions: {
      'page-to-host': { heading: 'Strona → host', intro: 'Wysyłane przez stronę Snap4ID do Państwa aplikacji.' },
      'host-to-page': {
        heading: 'Host → strona',
        intro: 'Wysyłane przez Państwa aplikację do strony (komponent React Native robi to za Państwa).',
      },
    },
    noFields: 'Brak pól: `payload` to `{}`.',
    web: (p) => [
      '## Strona internetowa',
      '',
      `W serwisie internetowym strona Snap4ID działa w ramce (iframe), a hostem jest [skrypt \`v1.js\` lub komponent React](${p}/integrate/web/):`,
      'to one wysyłają i odczytują wszystko poniżej, więc nie trzeba tego pisać. Strona i skrypt najpierw wymieniają trzy zwykłe',
      'obiekty, a potem takie same koperty jak powyżej, zawsze między dokładnie określonymi originami.',
      '',
      '`job.created`, `job.completed`, `stepChanged`, `canGoBack`, `close`, `error`, `back` i `consent.changed` są takie same',
      'jak powyżej. `price.result`, `artifact.save` i `artifact.share` nie są używane. Nowe lub inne są:',
    ],
    webGroups: { frames: 'Handshake', 'page-to-host': 'Strona → skrypt', 'host-to-page': 'Skrypt → strona' },
    receipts: ['## Potwierdzenia zakupu', '', '`receipt` w udanym `purchase.result`, rozróżniane polem `kind`.'],
    formats: [
      '## Formaty',
      '',
      'Nazwane formaty tekstowe używane w tabelach powyżej.',
      '',
      '| Format | Reguła | Przykład |',
    ],
    errorsTitle: 'Kody błędów',
    errorsDescription:
      'Każdy kod błędu, który może zobaczyć integracja partnera (mostek, komponent, weryfikator zakupów, Partner API), i co z nim zrobić.',
    errorsIntro: [
      '**W aplikacji:** `onError` komponentu React Native (lub wiadomości `error` w natywnym mostku) dostaje kody mostka i',
      'komponentu. Serwer, który sprawdza zakupy, widzi kody weryfikatora zakupów i Partner API.',
      '',
      '**W serwisie internetowym:** kody samego skryptu opisuje [skrypt dla serwisów](/pl/integrate/web/reference/#błędy).',
      'Skrypt przekazuje też kody, które strona wysyła w [wiadomości mostka `error`](#wiadomość-mostka-error), a Państwa',
      'serwer widzi kody [Partner API](#partner-api).',
      '',
      'Kod **krytyczny** kończy sesję.',
    ],
    bridgeHead: [
      '## Wiadomość mostka `error`',
      '',
      '`payload` `{ code, fatal, message?, paymentRef? }`, w obu kierunkach. `fatal` jest stałe dla kodu; `message` służy',
      'wyłącznie do logów; `paymentRef` występuje tylko przy `duplicate_purchase`. Przy kodzie krytycznym komponent',
      "wywołuje `onClose({ reason: 'fatal' })`.",
      '',
      '| Kod | Krytyczny | Wysyła | Znaczenie | Co zrobić |',
    ],
    page: 'strona',
    host: 'host',
    additive:
      'Kody są addytywne: nowy kod to nowa wersja minor protokołu. Nieznany kod niekrytyczny należy traktować jak wpis w logu.',
    componentHead: [
      '## `onError` komponentu',
      '',
      '`@snap4id-sdk/app-embed` zgłasza powyższe kody mostka oraz własne (nigdy nie wysyłane przez mostek). `onError`',
      'otrzymuje `{ code, fatal, message?, paymentRef?, jobId?, transactionId? }`.',
      '',
      '| Kod | Krytyczny | Znaczenie | Co zrobić |',
    ],
    verifierHead: (p) => [
      '## Weryfikator zakupów',
      '',
      `Weryfikator Snap4ID (oraz nasz [gotowy serwer weryfikatora](${p}/set-up-payments/our-verifier-server/))`,
      'odpowiada `{ "error": { "code" } }`. Strona zgłasza ostateczną odmowę jako `unlock_rejected`, a `already_paid` jako',
      '`duplicate_purchase`; odpowiedzi ponawialne strona ponawia sama.',
      '',
      '| Kod | HTTP | Ponawiane | Znaczenie |',
    ],
    partnerHead: [
      '## Partner API',
      '',
      'Odpowiada `{ "error": { "code" } }`. `@snap4id-sdk/partner-api` zgłasza jeden typowany błąd na kod',
      '(`isPartnerApiError(e, code)`), z `error.requestId` dla wsparcia; wiersze oznaczone *klient* zgłasza sam klient.',
      '',
      '| Kod | HTTP | Co zrobić |',
    ],
    client: '*klient*',
  },
};

const NOTES = {
  en: {
    messages: MESSAGE_DOCS,
    web: WEB_MESSAGE_DOCS,
    formats: {},
    errors: { ERROR_NOTES, COMPONENT_ERROR_NOTES, VERIFIER_NOTES, PARTNER_API_NOTES },
  },
  pl: { messages: MESSAGE_DOCS_PL, web: WEB_MESSAGE_DOCS_PL, formats: FORMATS_PL, errors: ERRORS_PL },
};

// --- bridge messages -------------------------------------------------------------------------------------------

const divider = (head) =>
  '| ' +
  head
    .split('|')
    .slice(1, -1)
    .map(() => '---')
    .join(' | ') +
  ' |';

function fieldTable(list, describe, t) {
  const out = [t.fieldHead, divider(t.fieldHead)];
  for (const row of list)
    out.push(`| ${code(row.path)} | ${row.type} | ${row.required ? t.yes : ''} | ${cell(describe(row.path))} |`);
  return [...out, ''];
}

// The English entry with the locale's text over it; a locale entry must cover every text the English one has.
function localized(lang, key, group = 'messages') {
  const en = NOTES.en[group][key];
  if (lang === 'en') return en;
  const tr = NOTES[lang][group][key] ?? fail(`no ${lang} MESSAGE_DOCS entry for ${key}`);
  for (const field of ['summary', 'badges', 'notes']) if (en[field] && !tr[field]) fail(`${lang} ${key}: no ${field}`);
  for (const path of Object.keys(en.fields ?? {}))
    if (!tr.fields?.[path]) fail(`${lang} ${key}: no description for field ${path}`);
  return { ...en, summary: tr.summary, badges: tr.badges ?? en.badges, notes: tr.notes, fields: tr.fields ?? {} };
}

// A union of objects as one object: every property, with the values of all variants; required when all require it.
function mergeVariants(schema) {
  const variants = schema.oneOf ?? schema.anyOf;
  if (!variants) return schema;
  const properties = {};
  for (const variant of variants)
    for (const [name, prop] of Object.entries(variant.properties)) {
      const values = (p) => p.enum ?? (p.const === undefined ? [] : [p.const]);
      const all = [...new Set([...values(properties[name] ?? {}), ...values(prop)])];
      properties[name] = all.length > 1 ? { type: prop.type, enum: all } : prop;
    }
  const required = Object.keys(properties).filter((name) => variants.every((v) => v.required?.includes(name)));
  return { type: 'object', properties, required };
}

function webMessages(lang) {
  const t = TEXT[lang];
  const webDir = join(packageDir('embed-protocol'), 'schema/web');
  const parts = [...t.web(t.prefix), ''];
  const seen = new Set();
  for (const [folder, heading] of Object.entries(t.webGroups)) {
    parts.push(`### ${heading}`, '');
    const rank = (file) => WEB_MESSAGE_DOCS[`web/${folder}/${file.replace(/\.schema\.json$/, '')}`]?.order ?? 99;
    const files = readdirSync(join(webDir, folder))
      .filter((f) => f.endsWith('.schema.json'))
      .sort((a, b) => rank(a) - rank(b));
    for (const file of files) {
      const name = file.replace(/\.schema\.json$/, '');
      const key = `web/${folder}/${name}`;
      if (!WEB_MESSAGE_DOCS[key]) fail(`no WEB_MESSAGE_DOCS entry for ${key}`);
      const meta = localized(lang, key, 'web');
      seen.add(key);
      const schema = readJson(join(webDir, folder, file));
      const list = rows(mergeVariants(schema));
      const describe = (path) => meta.fields[path] ?? fail(`WEB_MESSAGE_DOCS ${key}: no description for field ${path}`);
      for (const path of Object.keys(meta.fields))
        if (!list.some((r) => r.path === path)) fail(`WEB_MESSAGE_DOCS ${key}: field ${path} is not in the schema`);
      const payload = folder === 'frames' ? meta.example : meta.example.payload;
      const errors = validate(schema, payload);
      if (errors.length) fail(`WEB_MESSAGE_DOCS ${key}: example does not match the schema:\n  ${errors.join('\n  ')}`);
      const { id, replyTo } = meta.example;
      const example =
        folder === 'frames' ? payload : { v: 1, id, type: name, payload, ...(replyTo ? { replyTo } : {}) };
      parts.push(`#### ${code(name)} (web)`, '', meta.summary, '');
      parts.push(`<p class="s4-meta">${meta.badges.map((b) => `<span>${b}</span>`).join('')}</p>`, '');
      parts.push(...fieldTable(list, describe, t), '```json', JSON.stringify(example, null, 2), '```', '');
    }
  }
  for (const key of Object.keys(NOTES[lang].web))
    if (!seen.has(key)) fail(`${lang} WEB_MESSAGE_DOCS ${key}: no such schema`);
  return parts;
}

function messages(lang, extra = []) {
  const t = TEXT[lang];
  const p = t.prefix;
  const schemaDir = join(packageDir('embed-protocol'), 'schema');
  const seen = new Set();
  const order = (folder) => (file) => MESSAGE_DOCS[`${folder}/${file.replace(/\.schema\.json$/, '')}`]?.order ?? 99;
  const parts = [
    frontmatter(
      t.messagesTitle,
      t.messagesDescription,
      ['embed-protocol', 'web-embed'],
      ['sidebar:', '  order: 2', 'tableOfContents:', '  maxHeadingLevel: 4', ...extra],
    ),
    "import { Tabs, TabItem } from '@astrojs/starlight/components';",
    '',
    generatedNote('embed-protocol schema/', true),
    ...t.messagesIntro(p),
    '',
  ];
  for (const folder of ['page-to-host', 'host-to-page']) {
    const { heading, intro } = t.directions[folder];
    parts.push(`## ${heading}`, '', intro, '');
    const rank = order(folder);
    const files = readdirSync(join(schemaDir, folder))
      .filter((f) => f.endsWith('.schema.json'))
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    for (const file of files) {
      const name = file.replace(/\.schema\.json$/, '');
      const key = `${folder}/${name}`;
      if (!MESSAGE_DOCS[key]) fail(`no MESSAGE_DOCS entry for bridge message ${key}`);
      const meta = localized(lang, key);
      seen.add(key);
      const schema = readJson(join(schemaDir, folder, file));
      parts.push(`### ${code(name)}`, '', meta.summary.trim(), '');
      parts.push(`<p class="s4-meta">${meta.badges.map((b) => `<span>${b}</span>`).join('')}</p>`, '');
      const variants = schema.oneOf ?? schema.anyOf;
      const describe = (path) => meta.fields?.[path] ?? fail(`MESSAGE_DOCS ${key}: no description for field ${path}`);
      if (variants && variants.every((v) => v.properties?.code?.const !== undefined)) {
        const list = [
          { path: 'code', type: 'string (error code)', required: true },
          { path: 'fatal', type: 'boolean', required: true },
          { path: 'message', type: 'string', required: false },
          ...(variants.some((v) => v.properties.paymentRef)
            ? [{ path: 'paymentRef', type: 'string (payment ref)', required: false }]
            : []),
        ];
        parts.push(...fieldTable(list, describe, t));
      } else {
        const list = rows(schema);
        if (list.length === 0) parts.push(t.noFields, '');
        else parts.push(...fieldTable(list, describe, t));
        for (const path of Object.keys(meta.fields ?? {}))
          if (!list.some((r) => r.path === path)) fail(`MESSAGE_DOCS ${key}: field ${path} is not in the schema`);
      }
      const errors = validate(schema, meta.example.payload);
      if (errors.length) fail(`MESSAGE_DOCS ${key}: example does not match the schema:\n  ${errors.join('\n  ')}`);
      const envelope = {
        v: 1,
        id: meta.example.id,
        type: name,
        payload: meta.example.payload,
        ...(meta.example.replyTo ? { replyTo: meta.example.replyTo } : {}),
      };
      parts.push(
        '<Tabs syncKey="bridge-example">',
        '<TabItem label="JSON">',
        '',
        '```json',
        JSON.stringify(envelope, null, 2),
        '```',
        '',
        '</TabItem>',
        '<TabItem label="TypeScript">',
        '',
        '```ts',
        meta.ts.trim(),
        '```',
        '',
        '</TabItem>',
        '</Tabs>',
        '',
      );
      if (meta.notes) parts.push(meta.notes.trim(), '');
    }
  }

  parts.push(...webMessages(lang));
  parts.push(...t.receipts, '');
  const receipts = readdirSync(join(schemaDir, 'receipts'))
    .filter((f) => f.endsWith('.schema.json') && f !== 'receipt.schema.json')
    .sort((a, b) => order('receipts')(a) - order('receipts')(b));
  for (const file of receipts) {
    const name = file.replace(/\.schema\.json$/, '');
    const key = `receipts/${name}`;
    if (!MESSAGE_DOCS[key]) fail(`no MESSAGE_DOCS entry for receipt ${name}`);
    const meta = localized(lang, key);
    seen.add(key);
    const schema = readJson(join(schemaDir, 'receipts', file));
    const describe = (path) => meta.fields?.[path] ?? fail(`MESSAGE_DOCS ${key}: no description for ${path}`);
    parts.push(`### ${code(name)}`, '', meta.summary.trim(), '', ...fieldTable(rows(schema), describe, t));
    const errors = validate(schema, meta.example);
    if (errors.length) fail(`MESSAGE_DOCS ${key}: example does not match:\n  ${errors.join('\n  ')}`);
    parts.push('```json', JSON.stringify(meta.example, null, 2), '```', '');
  }
  for (const key of Object.keys(MESSAGE_DOCS)) if (!seen.has(key)) fail(`MESSAGE_DOCS ${key}: no such schema`);
  for (const key of Object.keys(NOTES[lang].messages))
    if (!MESSAGE_DOCS[key]) fail(`${lang} MESSAGE_DOCS ${key}: no such message`);

  parts.push(...t.formats, divider(t.formats.at(-1)));
  for (const [name, format] of Object.entries(FORMATS)) {
    for (const pattern of format.patterns)
      if (!new RegExp(pattern, 'u').test(format.example)) fail(`FORMATS ${name}: example does not match ${pattern}`);
    const rule =
      lang === 'en' ? format.rule : (NOTES[lang].formats[name] ?? fail(`no ${lang} FORMATS rule for ${name}`));
    parts.push(`| ${name} | ${cell(rule)} | ${code(format.example)} |`);
  }
  parts.push('');
  return parts.join('\n');
}

// --- error codes -----------------------------------------------------------------------------------------------

function parseCodeTable(file, constName, fieldPattern) {
  const source = readFileSync(file, 'utf8');
  const block =
    source.match(new RegExp(`${constName} = \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? fail(`${constName} not found in ${file}`);
  return [...block.matchAll(fieldPattern)].map((m) => m.slice(1));
}

function errorsPage(lang, extra = []) {
  const t = TEXT[lang];
  const p = t.prefix;
  const N = NOTES[lang].errors;
  const bridge = readJson(join(packageDir('embed-protocol'), 'schema/error-codes.json'));
  const component = parseCodeTable(
    join(packageDir('app-embed'), 'src/core/errors.ts'),
    'COMPONENT_ERROR_CODES',
    /^\s+(\w+): \{ fatal: (true|false) \}/gm,
  );
  const verifier = parseCodeTable(
    join(packageDir('purchase-verifier'), 'src/codes.ts'),
    'VERIFIER_ANSWERS',
    /^\s+(\w+): \{ status: (\d+), retryable: (true|false)/gm,
  ).filter(([name]) => name !== 'paid');
  const doc = readJson(contractFile('partner-api.openapi.json'));
  const partner = new Map();
  for (const item of Object.values(doc.paths))
    for (const op of Object.values(item))
      for (const [status, response] of Object.entries(op.responses))
        for (const name of Object.keys(response.content?.['application/json']?.examples ?? {}))
          if (status !== '200' && !partner.has(name)) partner.set(name, status);
  const clientCodes = parseCodeTable(
    join(packageDir('partner-api'), 'src/errors.ts'),
    'ErrorCode',
    /^\s+\w+: '(\w+)'/gm,
  )
    .map(([name]) => name)
    .filter((name) => !partner.has(name));

  const need = (notes, list, label) => {
    const missing = list.filter((c) => !notes?.[c]);
    if (missing.length) fail(`no ${lang} ${label} entry for: ${missing.join(', ')}`);
    const extraCodes = Object.keys(notes).filter((c) => !list.includes(c));
    if (extraCodes.length) fail(`${lang} ${label} has codes the source does not: ${extraCodes.join(', ')}`);
  };
  need(N.ERROR_NOTES, Object.keys(bridge), 'ERROR_NOTES');
  need(
    N.COMPONENT_ERROR_NOTES,
    component.map(([c]) => c),
    'COMPONENT_ERROR_NOTES',
  );
  need(
    N.VERIFIER_NOTES,
    verifier.map(([c]) => c),
    'VERIFIER_NOTES',
  );
  need(N.PARTNER_API_NOTES, [...partner.keys(), ...clientCodes], 'PARTNER_API_NOTES');

  const fatal = (yes) => (yes ? `**${t.yes}**` : t.no);
  const lines = [
    frontmatter(
      t.errorsTitle,
      t.errorsDescription,
      ['app-embed', 'embed-protocol', 'partner-api', 'purchase-verifier'],
      ['sidebar:', '  order: 6', ...extra],
    ),
    generatedNote(
      'embed-protocol schema/error-codes.json, the component and verifier code tables and the Partner API OpenAPI document',
      false,
    ),
    ...t.errorsIntro,
    '',
    ...t.bridgeHead,
    divider(t.bridgeHead.at(-1)),
  ];
  for (const [name, info] of Object.entries(bridge)) {
    const by = info.directions.map((d) => (d === 'page-to-host' ? t.page : t.host)).join(', ');
    const note = N.ERROR_NOTES[name];
    lines.push(`| ${code(name)} | ${fatal(info.fatal)} | ${by} | ${cell(note.meaning)} | ${cell(note.action)} |`);
  }
  lines.push('', t.additive, '', ...t.componentHead, divider(t.componentHead.at(-1)));
  for (const [name, isFatal] of component) {
    const note = N.COMPONENT_ERROR_NOTES[name];
    lines.push(`| ${code(name)} | ${fatal(isFatal === 'true')} | ${cell(note.meaning)} | ${cell(note.action)} |`);
  }
  const vHead = t.verifierHead(p);
  lines.push('', ...vHead, divider(vHead.at(-1)));
  for (const [name, status, retryable] of verifier)
    lines.push(
      `| ${code(name)} | ${status} | ${retryable === 'true' ? t.yes : t.no} | ${cell(N.VERIFIER_NOTES[name])} |`,
    );
  lines.push('', ...t.partnerHead, divider(t.partnerHead.at(-1)));
  for (const [name, status] of partner)
    lines.push(`| ${code(name)} | ${status} | ${cell(N.PARTNER_API_NOTES[name])} |`);
  for (const name of clientCodes) lines.push(`| ${code(name)} | ${t.client} | ${cell(N.PARTNER_API_NOTES[name])} |`);
  lines.push('');
  return lines.join('\n');
}

// --- Partner API (public OpenAPI copy for starlight-openapi) ---------------------------------------------------

function deepClean(value) {
  if (Array.isArray(value)) return value.map(deepClean);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key.startsWith('x-snap4id-') || key === 'vectors' || key === 'spec') continue;
      out[key] =
        (key === 'description' || key === 'summary') && typeof item === 'string' ? cleanText(item) : deepClean(item);
    }
    return out;
  }
  return value;
}

function partnerApi() {
  const source = readJson(contractFile('partner-api.openapi.json'));
  const signing = source['x-snap4id-request-signing'] ?? fail('x-snap4id-request-signing missing');
  const hook = source['x-snap4id-webhook-signing'] ?? fail('x-snap4id-webhook-signing missing');
  const doc = deepClean(source);
  doc.servers = [{ url: 'https://snap4.id', description: 'Production' }];
  doc.tags = TAGS.map(({ name, description }) => ({ name, description }));
  const tagOf = Object.fromEntries(TAGS.flatMap(({ name, operations }) => operations.map((id) => [id, name])));
  const operations = [...Object.values(doc.paths), ...Object.values(doc.webhooks ?? {})].flatMap((item) =>
    Object.values(item),
  );
  for (const op of operations) {
    op.tags = [tagOf[op.operationId] ?? fail(`no TAGS entry for operation ${op.operationId}`)];
    const samples = CODE_SAMPLES[op.operationId];
    if (samples)
      op['x-codeSamples'] = samples.map((s) => ({ lang: s.lang, label: s.label, source: s.source.trim() + '\n' }));
  }
  for (const id of Object.keys(CODE_SAMPLES))
    if (!operations.some((op) => op.operationId === id)) fail(`CODE_SAMPLES ${id}: no such operation`);

  const minutes = (ms) => `${ms / 60_000} minutes`;
  doc.info = {
    title: 'Partner API',
    version: source.info.version,
    description: [
      'Server-to-server API between your backend and Snap4ID: unlock a job after you verified a store purchase (or, on',
      'your website, gave the user a grant), read a job and its files, and receive the signed `job.paid` webhook.',
      'Server-side only: requests are signed with your',
      'Ed25519 private key, which never leaves your backend. `@snap4id-sdk/partner-api` signs, retries and parses for you;',
      'these pages are the wire contract. The OpenAPI document ships in the SDK repository under `contracts/`.',
      '',
      '## Errors',
      '',
      'Errors are `{ "error": { "code": "<code>" } }`. `5XX` answers are retryable with a fresh request id. A job is',
      'visible only to the partner that embedded it; anything else answers `404 not_found`, exactly like a missing job.',
      '',
      '## Request signing',
      '',
      `Every request except ${signing.unsigned_routes.map(code).join(', ')} carries five headers: ${signing.headers.map(code).join(', ')}.`,
      `The signature is Ed25519, ${signing.signature_encoding}, over these fields joined by ${signing.canonical_separator}:`,
      '',
      ...signing.canonical_fields.map((f, i) => `${i + 1}. ${f}`),
      '',
      `Timestamp skew at most ${minutes(signing.max_skew_ms)}; a request id is accepted once within ${minutes(signing.nonce_ttl_ms)};`,
      `body at most ${signing.body_limit_bytes / 1024} KiB. A failure answers \`401 unauthorized\` (the reason is only in Snap4ID's logs).`,
      '',
      '## Webhook signing',
      '',
      `\`job.paid\` deliveries carry ${hook.headers.map(code).join(', ')}. The signature is Ed25519, ${hook.signature_encoding},`,
      `over these fields joined by ${hook.canonical_separator}:`,
      '',
      ...hook.canonical_fields.map((f, i) => `${i + 1}. ${f}`),
      '',
      `Skew at most ${minutes(hook.max_skew_ms)}. Delivery is retried for ${hook.delivery_window_ms / 3_600_000} hours; answer`,
      `\`${hook.stop_status}\` only to stop an event for good. Keys: ${code(hook.keys)}.`,
    ].join('\n'),
  };
  return JSON.stringify(doc, null, 2) + '\n';
}

// --- main ------------------------------------------------------------------------------------------------------

const files = {
  [join(site, 'src/versions.json')]: versions(),
  [join(site, 'src/generated/shim.json')]: await shim(),
  [join(site, 'src/openapi/partner-api.json')]: partnerApi(),
};
// English pages, then their Polish counterparts stamped with the hash of the English text they translate
// (`sourceHash`, checked by tests/site.test.mjs like every hand-translated page).
for (const [path, build] of [
  ['reference/bridge-protocol/messages.mdx', messages],
  ['reference/errors.md', errorsPage],
]) {
  const en = build('en');
  files[join(docs, path)] = en;
  files[join(docs, 'pl', path)] = build('pl', [`sourceHash: '${sourceHash(en)}'`]);
}

const check = process.argv.includes('--check');
const stale = [];
for (const [path, content] of Object.entries(files)) {
  const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (current === content) continue;
  if (check) stale.push(path.slice(root.length + 1));
  else {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    console.log(`wrote ${path.slice(root.length + 1)}`);
  }
}
if (stale.length) {
  console.error(`stale generated docs (run \`npm run --workspace docs-site generate\`):\n  ${stale.join('\n  ')}`);
  process.exit(1);
}
if (check) console.log('generated docs are up to date');
