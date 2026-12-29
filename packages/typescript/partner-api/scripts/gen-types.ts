/**
 * Generates `src/generated/openapi.ts` (TypeScript types) and `src/generated/document.ts` (the OpenAPI document as a
 * `const`) from the verbatim services contract copy `contracts/partner-api.openapi.json`
 *. Both files are committed; `tests/generated.test.ts` regenerates them in memory and fails on
 * any difference.
 *
 * The type emitter is deliberately small and strict: it understands exactly the OpenAPI 3.1 / JSON Schema 2020-12
 * subset the contract uses and throws on any other keyword, so a contract change that it cannot express fails the
 * generation (and the drift test) instead of producing a silently wrong type. Validation-only keywords (`pattern`,
 * `format`, bounds) are kept in JSDoc; cross-field rules (`dependentRequired`, `if` / `then`) are noted in JSDoc and
 * narrowed by hand in `src/types.ts`. Run-time validation always uses the document itself (Ajv, `src/schemas.ts`).
 *
 * Run: `npm run --workspace packages/partner-api generate`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';

const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CONTRACT_PATH = resolve(PACKAGE_DIR, '../../../contracts/partner-api.openapi.json');
export const GENERATED_DIR = join(PACKAGE_DIR, 'src/generated');
const SOURCE_LABEL = 'contracts/partner-api.openapi.json';

/** File name under `src/generated/` → content. */
export type GeneratedFiles = Record<'openapi.ts' | 'document.ts', string>;

/** Matches the hash line of a generated header; group 1 is the source's SHA-256 (lower-case hex). */
export const SOURCE_HASH_LINE = /^\/\/ Source SHA-256: ([0-9a-f]{64})$/m;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

class UnsupportedContractError extends Error {
  constructor(pointer: string, detail: string) {
    super(`gen-types: ${detail} at ${pointer || '#'}; extend packages/partner-api/scripts/gen-types.ts`);
    this.name = 'UnsupportedContractError';
  }
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function child(pointer: string, ...tokens: (string | number)[]): string {
  return tokens.reduce<string>((p, t) => `${p}/${String(t).replace(/~/g, '~0').replace(/\//g, '~1')}`, pointer);
}

function asObject(value: Json | undefined, pointer: string): JsonObject {
  if (!isObject(value)) throw new UnsupportedContractError(pointer, 'expected an object');
  return value;
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
function key(name: string): string {
  return IDENTIFIER.test(name) ? name : JSON.stringify(name);
}
function statusKey(status: string): string {
  return /^[1-5]\d\d$/.test(status) ? status : JSON.stringify(status);
}

function literal(value: Json, pointer: string): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return JSON.stringify(value);
  }
  throw new UnsupportedContractError(pointer, 'non-scalar const / enum value');
}

function jsDoc(lines: string[]): string {
  const body = lines.filter((l) => l.length > 0).map((l) => l.replace(/\*\//g, '*\\/'));
  if (body.length === 0) return '';
  return `/**\n${body.map((l) => ` * ${l}`).join('\n')}\n */\n`;
}

// --- JSON Schema subset → TypeScript --------------------------------------------------------------------------------

/** Keywords that only annotate. */
const ANNOTATIONS = new Set(['description', 'title', 'examples', 'example', '$comment', 'deprecated']);
/** Value constraints TypeScript cannot express; kept in JSDoc, enforced at run time by Ajv. */
const VALIDATION_ONLY = new Set([
  'pattern',
  'format',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
]);
/** Cross-field object rules; noted in JSDoc, narrowed by hand in `src/types.ts`, enforced at run time by Ajv. */
const CROSS_FIELD = new Set(['dependentRequired', 'if', 'then', 'else']);
const STRUCTURAL = new Set([
  '$ref',
  'type',
  'const',
  'enum',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'anyOf',
  'oneOf',
]);
const SCALAR_TYPES: Record<string, string> = {
  string: 'string',
  integer: 'number',
  number: 'number',
  boolean: 'boolean',
  null: 'null',
};

interface Emitter {
  schemaNames: ReadonlySet<string>;
}

function schemaDoc(schema: JsonObject): string[] {
  const lines: string[] = [];
  if (typeof schema.description === 'string') lines.push(...schema.description.split('\n'));
  for (const name of VALIDATION_ONLY) {
    if (schema[name] !== undefined) lines.push(`@${name} ${JSON.stringify(schema[name])}`);
  }
  for (const name of CROSS_FIELD) {
    if (schema[name] !== undefined) {
      lines.push(`@${name} ${JSON.stringify(schema[name])} (not expressed in this type; see src/types.ts)`);
    }
  }
  return lines;
}

function emitSchema(emitter: Emitter, value: Json | undefined, pointer: string): string {
  const schema = asObject(value, pointer);
  for (const name of Object.keys(schema)) {
    if (!ANNOTATIONS.has(name) && !VALIDATION_ONLY.has(name) && !CROSS_FIELD.has(name) && !STRUCTURAL.has(name)) {
      throw new UnsupportedContractError(child(pointer, name), `unsupported JSON Schema keyword "${name}"`);
    }
  }

  if (schema.$ref !== undefined) {
    const extra = Object.keys(schema).filter((k) => k !== '$ref' && !ANNOTATIONS.has(k));
    if (extra.length > 0) throw new UnsupportedContractError(pointer, `$ref beside ${extra.join(', ')}`);
    const match = typeof schema.$ref === 'string' ? /^#\/components\/schemas\/([^/]+)$/.exec(schema.$ref) : null;
    if (!match || !emitter.schemaNames.has(match[1]!)) {
      throw new UnsupportedContractError(pointer, `unresolvable $ref ${JSON.stringify(schema.$ref)}`);
    }
    return `components['schemas'][${JSON.stringify(match[1])}]`;
  }

  if (schema.const !== undefined) return literal(schema.const, child(pointer, 'const'));
  if (schema.enum !== undefined) {
    if (!Array.isArray(schema.enum) || schema.enum.length === 0) {
      throw new UnsupportedContractError(child(pointer, 'enum'), 'empty or non-array enum');
    }
    return schema.enum.map((v, i) => literal(v, child(pointer, 'enum', i))).join(' | ');
  }

  const union = schema.anyOf === undefined ? 'oneOf' : 'anyOf';
  if (schema[union] !== undefined) return emitUnion(emitter, schema, union, pointer);

  const type = schema.type;
  if (type === undefined) {
    if (schema.properties !== undefined || schema.items !== undefined) {
      throw new UnsupportedContractError(pointer, 'properties / items without a type');
    }
    return 'unknown';
  }
  if (typeof type !== 'string') throw new UnsupportedContractError(child(pointer, 'type'), 'non-string type');
  if (type in SCALAR_TYPES) return SCALAR_TYPES[type]!;
  if (type === 'array') {
    if (schema.items === undefined) throw new UnsupportedContractError(pointer, 'array without items');
    return `(${emitSchema(emitter, schema.items, child(pointer, 'items'))})[]`;
  }
  if (type === 'object') return emitObject(emitter, schema, pointer);
  throw new UnsupportedContractError(child(pointer, 'type'), `unsupported type "${type}"`);
}

/** `anyOf` / `oneOf` as a TypeScript union. Structure beside it would narrow the members, so it is refused. */
function emitUnion(emitter: Emitter, schema: JsonObject, name: 'anyOf' | 'oneOf', pointer: string): string {
  const beside = Object.keys(schema).filter((k) => k !== name && STRUCTURAL.has(k));
  if (beside.length > 0) throw new UnsupportedContractError(pointer, `${name} beside ${beside.join(', ')}`);
  const members = schema[name];
  if (!Array.isArray(members) || members.length === 0) {
    throw new UnsupportedContractError(child(pointer, name), 'empty or non-array union');
  }
  return members.map((member, i) => `(${emitSchema(emitter, member, child(pointer, name, i))})`).join(' | ');
}

function emitObject(emitter: Emitter, schema: JsonObject, pointer: string): string {
  if (schema.additionalProperties !== undefined && schema.additionalProperties !== false) {
    throw new UnsupportedContractError(child(pointer, 'additionalProperties'), 'open additionalProperties');
  }
  const properties = asObject(schema.properties, child(pointer, 'properties'));
  const required = schema.required ?? [];
  if (!Array.isArray(required) || !required.every((r) => typeof r === 'string')) {
    throw new UnsupportedContractError(child(pointer, 'required'), 'non-string required list');
  }
  for (const name of required) {
    if (!(name in properties)) throw new UnsupportedContractError(child(pointer, 'required'), `"${name}" not declared`);
  }
  const members = Object.entries(properties).map(([name, propSchema]) => {
    const propPointer = child(pointer, 'properties', name);
    const doc = jsDoc(schemaDoc(asObject(propSchema, propPointer)));
    const optional = required.includes(name) ? '' : '?';
    return `${doc}${key(name)}${optional}: ${emitSchema(emitter, propSchema, propPointer)};`;
  });
  return `{\n${members.join('\n')}\n}`;
}

// --- OpenAPI document → paths / webhooks / operations / components -------------------------------------------------

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;
const PATH_ITEM_KEYS = new Set<string>([...METHODS, 'summary', 'description', 'parameters']);
const OPERATION_KEYS = new Set([
  'operationId',
  'tags',
  'summary',
  'description',
  'security',
  'parameters',
  'requestBody',
  'responses',
  'deprecated',
]);
const PARAMETER_LOCATIONS = ['query', 'header', 'path', 'cookie'] as const;

function checkKeys(object: JsonObject, allowed: ReadonlySet<string>, pointer: string): void {
  for (const name of Object.keys(object)) {
    if (!allowed.has(name) && !name.startsWith('x-')) {
      throw new UnsupportedContractError(child(pointer, name), `unsupported key "${name}"`);
    }
  }
}

function emitContent(emitter: Emitter, content: Json | undefined, pointer: string): string {
  const media = asObject(content, pointer);
  const entries = Object.entries(media).map(([type, mediaObject]) => {
    const mediaPointer = child(pointer, type);
    const m = asObject(mediaObject, mediaPointer);
    checkKeys(m, new Set(['schema', 'examples', 'example']), mediaPointer);
    const body = m.schema === undefined ? 'unknown' : emitSchema(emitter, m.schema, child(mediaPointer, 'schema'));
    return `${JSON.stringify(type)}: ${body};`;
  });
  return `{\n${entries.join('\n')}\n}`;
}

function emitParameters(emitter: Emitter, parameters: JsonObject[], pointer: string): string {
  const byLocation = new Map<string, string[]>();
  parameters.forEach((p, i) => {
    const pPointer = child(pointer, i);
    checkKeys(p, new Set(['name', 'in', 'required', 'description', 'schema', 'deprecated']), pPointer);
    if (typeof p.name !== 'string' || !PARAMETER_LOCATIONS.includes(p.in as (typeof PARAMETER_LOCATIONS)[number])) {
      throw new UnsupportedContractError(pPointer, 'parameter without a name or a known location');
    }
    const optional = p.required === true ? '' : '?';
    const doc = jsDoc(typeof p.description === 'string' ? p.description.split('\n') : []);
    const member = `${doc}${key(p.name)}${optional}: ${emitSchema(emitter, p.schema, child(pPointer, 'schema'))};`;
    byLocation.set(p.in as string, [...(byLocation.get(p.in as string) ?? []), member]);
  });
  const members = PARAMETER_LOCATIONS.map((location) => {
    const list = byLocation.get(location);
    return list ? `${location}: {\n${list.join('\n')}\n};` : `${location}?: never;`;
  });
  return `{\n${members.join('\n')}\n}`;
}

function emitResponses(emitter: Emitter, responses: Json | undefined, pointer: string): string {
  const entries = Object.entries(asObject(responses, pointer)).map(([status, responseValue]) => {
    const rPointer = child(pointer, status);
    if (!/^([1-5]\d\d|[1-5]XX|default)$/.test(status)) {
      throw new UnsupportedContractError(rPointer, `unsupported response status "${status}"`);
    }
    const response = asObject(responseValue, rPointer);
    checkKeys(response, new Set(['description', 'headers', 'content']), rPointer);
    const headerMembers = Object.entries(
      response.headers === undefined ? {} : asObject(response.headers, rPointer),
    ).map(([name, headerValue]) => {
      const hPointer = child(rPointer, 'headers', name);
      const header = asObject(headerValue, hPointer);
      checkKeys(header, new Set(['description', 'required', 'schema', 'deprecated']), hPointer);
      const optional = header.required === true ? '' : '?';
      return `${key(name)}${optional}: ${emitSchema(emitter, header.schema, child(hPointer, 'schema'))};`;
    });
    const headers = `headers: {\n${[...headerMembers, '[name: string]: unknown;'].join('\n')}\n};`;
    const content =
      response.content === undefined
        ? 'content?: never;'
        : `content: ${emitContent(emitter, response.content, child(rPointer, 'content'))};`;
    const doc = jsDoc(typeof response.description === 'string' ? response.description.split('\n') : []);
    return `${doc}${statusKey(status)}: {\n${headers}\n${content}\n};`;
  });
  return `{\n${entries.join('\n')}\n}`;
}

interface Operation {
  operationId: string;
  body: string;
}

function emitOperation(emitter: Emitter, op: JsonObject, inherited: JsonObject[], pointer: string): Operation {
  checkKeys(op, OPERATION_KEYS, pointer);
  if (typeof op.operationId !== 'string' || !IDENTIFIER.test(op.operationId)) {
    throw new UnsupportedContractError(pointer, 'operation without an identifier operationId');
  }
  const own = (op.parameters ?? []) as Json[];
  if (!Array.isArray(own)) throw new UnsupportedContractError(child(pointer, 'parameters'), 'non-array parameters');
  const ownObjects = own.map((p, i) => asObject(p, child(pointer, 'parameters', i)));
  const merged = [
    ...inherited.filter((p) => !ownObjects.some((o) => o.name === p.name && o.in === p.in)),
    ...ownObjects,
  ];
  let requestBody = 'requestBody?: never;';
  if (op.requestBody !== undefined) {
    const rbPointer = child(pointer, 'requestBody');
    const rb = asObject(op.requestBody, rbPointer);
    checkKeys(rb, new Set(['description', 'required', 'content']), rbPointer);
    const optional = rb.required === true ? '' : '?';
    requestBody = `requestBody${optional}: {\ncontent: ${emitContent(emitter, rb.content, child(rbPointer, 'content'))};\n};`;
  }
  const doc = jsDoc([
    ...(typeof op.summary === 'string' ? [op.summary] : []),
    ...(typeof op.description === 'string' ? ['', ...op.description.split('\n')] : []),
  ]);
  const body = [
    `parameters: ${emitParameters(emitter, merged, child(pointer, 'parameters'))};`,
    requestBody,
    `responses: ${emitResponses(emitter, op.responses, child(pointer, 'responses'))};`,
  ].join('\n');
  return { operationId: op.operationId, body: `${doc}${op.operationId}: {\n${body}\n};` };
}

function emitPathItems(emitter: Emitter, items: JsonObject, pointer: string, operations: Operation[]): string {
  const entries = Object.entries(items).map(([name, itemValue]) => {
    const iPointer = child(pointer, name);
    const item = asObject(itemValue, iPointer);
    checkKeys(item, PATH_ITEM_KEYS, iPointer);
    const inheritedRaw = (item.parameters ?? []) as Json[];
    if (!Array.isArray(inheritedRaw)) throw new UnsupportedContractError(iPointer, 'non-array parameters');
    const inherited = inheritedRaw.map((p, i) => asObject(p, child(iPointer, 'parameters', i)));
    const methods = METHODS.map((method) => {
      if (item[method] === undefined) return `${method}?: never;`;
      const op = emitOperation(
        emitter,
        asObject(item[method], child(iPointer, method)),
        inherited,
        child(iPointer, method),
      );
      if (operations.some((o) => o.operationId === op.operationId)) {
        throw new UnsupportedContractError(child(iPointer, method), `duplicate operationId "${op.operationId}"`);
      }
      operations.push(op);
      return `${method}: operations[${JSON.stringify(op.operationId)}];`;
    });
    return `${JSON.stringify(name)}: {\n${methods.join('\n')}\n};`;
  });
  return `{\n${entries.join('\n')}\n}`;
}

function emitTypes(doc: JsonObject): string {
  checkKeys(
    doc,
    new Set([
      'openapi',
      'info',
      'servers',
      'tags',
      'paths',
      'webhooks',
      'components',
      'security',
      'externalDocs',
      'jsonSchemaDialect',
    ]),
    '',
  );
  if (typeof doc.openapi !== 'string' || !doc.openapi.startsWith('3.1.')) {
    throw new UnsupportedContractError('/openapi', `unsupported OpenAPI version ${JSON.stringify(doc.openapi)}`);
  }
  const components = asObject(doc.components ?? {}, '/components');
  checkKeys(components, new Set(['schemas', 'securitySchemes']), '/components');
  const schemas = asObject(components.schemas ?? {}, '/components/schemas');
  const emitter: Emitter = { schemaNames: new Set(Object.keys(schemas)) };

  const schemaMembers = Object.entries(schemas).map(([name, schema]) => {
    const pointer = child('/components/schemas', name);
    const docLines = schemaDoc(asObject(schema, pointer));
    return `${jsDoc(docLines)}${key(name)}: ${emitSchema(emitter, schema, pointer)};`;
  });

  const operations: Operation[] = [];
  const paths = emitPathItems(emitter, asObject(doc.paths ?? {}, '/paths'), '/paths', operations);
  const webhooks = emitPathItems(emitter, asObject(doc.webhooks ?? {}, '/webhooks'), '/webhooks', operations);

  return [
    `export type paths = ${paths};`,
    `export type webhooks = ${webhooks};`,
    `export type components = {\nschemas: {\n${schemaMembers.join('\n')}\n};\n};`,
    `export type operations = {\n${operations.map((o) => o.body).join('\n')}\n};`,
  ].join('\n\n');
}

// --- files ----------------------------------------------------------------------------------------------------------

function header(hash: string, what: string): string {
  return [
    `// Generated by packages/partner-api/scripts/gen-types.ts from ${SOURCE_LABEL} (${what}).`,
    '// Do not edit: run `npm run --workspace packages/partner-api generate` after tools/sync_contracts.sh.',
    `// Source SHA-256: ${hash}`,
    '',
  ].join('\n');
}

async function format(code: string, target: string): Promise<string> {
  const config = (await prettier.resolveConfig(target)) ?? {};
  return prettier.format(code, { ...config, filepath: target });
}

/** Both generated files, in memory, from the contract's raw bytes. Pure apart from reading prettier's config. */
export async function generate(source: Buffer | string = readFileSync(CONTRACT_PATH)): Promise<GeneratedFiles> {
  const bytes = typeof source === 'string' ? Buffer.from(source, 'utf8') : source;
  const hash = createHash('sha256').update(bytes).digest('hex');
  const doc = asObject(JSON.parse(bytes.toString('utf8')) as Json, '');

  const openapi = `${header(hash, 'types')}\n${emitTypes(doc)}\n`;
  const document = [
    header(hash, 'document'),
    '/** The Partner API OpenAPI 3.1 document, verbatim (keys in source order). Validate with `src/schemas.ts`. */',
    `export const partnerApiDocument = ${JSON.stringify(doc)} as const;`,
    '',
  ].join('\n');

  return {
    'openapi.ts': await format(openapi, join(GENERATED_DIR, 'openapi.ts')),
    'document.ts': await format(document, join(GENERATED_DIR, 'document.ts')),
  };
}

/** Write both files under `src/generated/`. */
export async function writeGenerated(dir: string = GENERATED_DIR): Promise<string[]> {
  const files = await generate();
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return Object.keys(files);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const written = await writeGenerated();
  process.stdout.write(`wrote ${written.map((n) => `src/generated/${n}`).join(', ')} from ${SOURCE_LABEL}\n`);
}
