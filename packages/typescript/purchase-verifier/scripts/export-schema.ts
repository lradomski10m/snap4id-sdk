/**
 * Exports the formats this package owns as JSON Schema under `schema/`. The Zod declarations stay the only source; the files are generated and committed,
 * and `tests/schema.test.ts` fails when they differ from what `buildSchemas()` returns.
 *
 * Run: `npm run --workspace packages/purchase-verifier schema`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { PartnerConfigSchema, UnlockKeyRecordSchema } from '../src/config/schema';
import { VerificationRequestSchema } from '../src/request';

export const SCHEMA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../schema');
export const SCHEMA_ID_BASE = 'https://schemas.snap4id.com/purchase-verifier/1.0/';

/** File name → content (two-space JSON, final newline). */
export type SchemaFiles = Record<string, string>;

const NOTES = {
  config:
    'Load-time rules not expressible here: partner_id must equal the partner id the document is loaded for; ' +
    'play_public_key must parse as an RSA public key; a production deployment refuses allowed_environments listing ' +
    'xcode or test, and allows sandbox only while sandbox_in_prod_until is in the future.',
  key: 'private_key_pem must parse as an unencrypted PKCS #8 Ed25519 private key. Secret: never logged.',
  request: 'Unknown top-level fields are ignored. Body limit 64 KiB.',
};

function toSchema(schema: z.ZodType, path: string, title: string, note: string): unknown {
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' }) as Record<string, unknown>;
  const { $schema, description, ...rest } = json;
  return {
    $schema,
    $id: `${SCHEMA_ID_BASE}${path}`,
    title,
    description: description ? `${String(description)} ${note}` : note,
    ...rest,
  };
}

/** Every generated file, in memory. Pure: no filesystem access. */
export function buildSchemas(): SchemaFiles {
  const files: SchemaFiles = {};
  const add = (path: string, schema: z.ZodType, title: string, note: string) => {
    files[path] = `${JSON.stringify(toSchema(schema, path, title, note), null, 2)}\n`;
  };
  add('partner-config.schema.json', PartnerConfigSchema, 'purchase verifier partner configuration', NOTES.config);
  add('unlock-key.schema.json', UnlockKeyRecordSchema, 'purchase verifier unlock key record', NOTES.key);
  add('verification-request.schema.json', VerificationRequestSchema, 'purchase verifier request', NOTES.request);
  return files;
}

/** Replace `schema/` with the generated files. */
export function writeSchemas(dir: string = SCHEMA_DIR): string[] {
  const files = buildSchemas();
  rmSync(dir, { recursive: true, force: true });
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return Object.keys(files);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const written = writeSchemas();
  process.stdout.write(`wrote ${written.length} schema files to ${SCHEMA_DIR}\n`);
}
