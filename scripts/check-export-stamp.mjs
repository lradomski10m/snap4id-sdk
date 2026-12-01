#!/usr/bin/env node
// One-way check: every file recorded in .sdk-export.json matches its hash, and every tracked file is recorded. Files
// come only from an export of the source repository (CONTRIBUTING.md); a direct edit, addition or removal fails here.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const stamp = JSON.parse(readFileSync('.sdk-export.json', 'utf8'));
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const problems = [];
for (const [file, hash] of Object.entries(stamp.files)) {
  if (!existsSync(file)) problems.push(`missing: ${file}`);
  else if (createHash('sha256').update(readFileSync(file)).digest('hex') !== hash) problems.push(`changed: ${file}`);
}
for (const file of tracked) {
  if (file !== '.sdk-export.json' && !(file in stamp.files)) problems.push(`not from an export: ${file}`);
}
if (problems.length) {
  console.error(`Files here change only through an export (CONTRIBUTING.md):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`export stamp ok: ${Object.keys(stamp.files).length} files from ${stamp.source_commit}`);
