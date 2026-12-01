#!/usr/bin/env node
// Marks Polish pages as up to date with their English source: writes `sourceHash` (the first 12 hex digits of the
// SHA-256 of the English page) into each named page's frontmatter. Run it only after updating the translation;
// tests/site.test.mjs fails while a Polish page's hash differs from its English page (the English text changed).
//
//   node scripts/stamp-translations.mjs src/content/docs/pl/how-it-works/flow.md [...]
//
// Generated Polish pages (reference/bridge-protocol/messages.mdx, reference/errors.md) are stamped by the generator.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceHash } from '../src/i18n.mjs';

const docs = resolve(dirname(fileURLToPath(import.meta.url)), '../src/content/docs');
const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('usage: node scripts/stamp-translations.mjs <Polish page> [...]');
  process.exit(2);
}
for (const file of files) {
  const rel = relative(join(docs, 'pl'), resolve(file));
  if (rel.startsWith('..')) throw new Error(`${file} is not under src/content/docs/pl/`);
  const hash = sourceHash(readFileSync(join(docs, rel), 'utf8'));
  const text = readFileSync(file, 'utf8');
  if (!/^sourceHash: .*$/m.test(text.split('\n---')[0])) throw new Error(`${file}: no sourceHash line in frontmatter`);
  writeFileSync(file, text.replace(/^sourceHash: .*$/m, `sourceHash: '${hash}'`));
  console.log(`${rel}: ${hash}`);
}
