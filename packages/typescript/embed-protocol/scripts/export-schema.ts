/**
 * Exports the protocol's Zod declarations as language-neutral JSON Schema files under `schema/`. The declarations stay the only source; the files are generated and committed, and
 * `tests/schema-drift.test.ts` fails when they differ from what `buildSchemas()` returns.
 *
 * Run: `npx tsx scripts/export-schema.ts` (npm script `schema`).
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ErrorCodes } from '../src/errors';
import { PaymentRefSchema, StoreBindingSchema } from '../src/binding';
import { HostCopySchema, HostThemeSchema } from '../src/host-overrides';
import { MoneySchema, ProductPricesSchema } from '../src/money';
import { AppStoreReceiptSchema, FakeReceiptSchema, PlayReceiptSchema, ReceiptSchema } from '../src/receipts';
import {
  ArtifactSchema,
  ConsentSchema,
  ENVELOPE_VERSION,
  HostToWeb,
  HostToWebPayloads,
  WebToHost,
  WebToHostPayloads,
} from '../src/messages';

export const SCHEMA_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../schema');
export const SCHEMA_ID_BASE = 'https://schemas.snap4id.com/embed-protocol/1.0/';

/** Relative path (forward slashes) → file content (two-space JSON, final newline). */
export type SchemaFiles = Record<string, string>;

const STORE_BINDING_NOTE =
  'Cross-field rule: the store binding (iOS appAccountToken / Android obfuscatedAccountId) must equal the payment reference of the same purchase.';

function toSchema(schema: z.ZodType, path: string, title: string, description?: string): unknown {
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'input' }) as Record<string, unknown>;
  const { $schema, ...rest } = json;
  return {
    $schema,
    $id: `${SCHEMA_ID_BASE}${path}`,
    title,
    ...(description ? { description } : {}),
    ...rest,
  };
}

function serialise(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** The envelope (the page and host share it); declared here because `messages.ts` keeps its parser schema private. */
const EnvelopeSchema = z.object({
  v: z.literal(ENVELOPE_VERSION),
  id: z.string().min(1),
  type: z.string().min(1),
  payload: z.unknown(),
  replyTo: z.string().min(1).optional(),
});

/** Every generated file, in memory. Pure: no filesystem access. */
export function buildSchemas(): SchemaFiles {
  const files: SchemaFiles = {};
  const add = (path: string, schema: z.ZodType, title: string, description?: string) => {
    files[path] = serialise(toSchema(schema, path, title, description));
  };

  for (const type of Object.values(WebToHost)) {
    add(
      `page-to-host/${type}.schema.json`,
      WebToHostPayloads[type],
      `page to host: ${type}`,
      'Payload of the message `type`.',
    );
  }
  for (const type of Object.values(HostToWeb)) {
    add(
      `host-to-page/${type}.schema.json`,
      HostToWebPayloads[type],
      `host to page: ${type}`,
      'Payload of the message `type`.',
    );
  }

  add('receipts/fake.schema.json', FakeReceiptSchema, 'fake receipt');
  add('receipts/app-store.schema.json', AppStoreReceiptSchema, 'App Store receipt');
  add('receipts/play.schema.json', PlayReceiptSchema, 'Play receipt');
  add('receipts/receipt.schema.json', ReceiptSchema, 'receipt', 'Discriminated on `kind`.');

  add(
    'common/envelope.schema.json',
    EnvelopeSchema,
    'envelope',
    'The message frame; `payload` is validated per `type`.',
  );
  add('common/money.schema.json', MoneySchema, 'money');
  add('common/artifact.schema.json', ArtifactSchema, 'artifact');
  add('common/consent.schema.json', ConsentSchema, 'consent');
  add('common/payment-ref.schema.json', PaymentRefSchema, 'payment reference');
  add('common/store-binding.schema.json', StoreBindingSchema, 'store binding', STORE_BINDING_NOTE);
  add('common/product-prices.schema.json', ProductPricesSchema, 'product prices');
  add(
    'common/host-theme.schema.json',
    HostThemeSchema,
    'host theme overrides',
    'hello.theme: partner-theme token path to value, the partner config theme format. The page validates keys and values against its partner-theme catalogue (unknown keys dropped, an invalid theme ignored) and merges the result over the partner config theme, host winning per key.',
  );
  add(
    'common/host-copy.schema.json',
    HostCopySchema,
    'host copy overrides',
    'hello.copy: whitelisted copy id to { lowercase locale: plain text }. Values are trimmed, single-line, without control characters, at most the per-id length; rendered as text. The page drops invalid entries one by one (parseHostCopy) and keeps the rest.',
  );

  files['error-codes.json'] = serialise(ErrorCodes);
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
