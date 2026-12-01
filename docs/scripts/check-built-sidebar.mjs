#!/usr/bin/env node
// After `astro build`: the rendered left sidebar of each locale's home page links to every content page of that
// locale. tests/site.test.mjs checks src/sidebar.mjs against the pages; this checks what Starlight actually rendered
// (labels, locale prefixes, base path), which the source check cannot see.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PL_ONLY } from '../src/i18n.mjs';

const site = fileURLToPath(new URL('..', import.meta.url));
const docsDir = join(site, 'src/content/docs');
const dist = join(site, 'dist');
const base = (process.env.DOCS_BASE ?? '/').replace(/\/?$/, '/');
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
const pathOf = (rel) => {
  const p = rel.replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '');
  return p ? `/${p}/` : '/';
};
const pages = files(docsDir)
  .filter((p) => /\.mdx?$/.test(p))
  .map((p) => relative(docsDir, p));

const problems = [];
for (const [locale, prefix] of [
  ['en', ''],
  ['pl', 'pl/'],
]) {
  const html = readFileSync(join(dist, prefix, 'index.html'), 'utf8');
  const nav = html.match(/<nav[^>]*class="sidebar[\s\S]*?<\/nav>/)?.[0];
  if (!nav) {
    problems.push(`${locale}: no sidebar in ${prefix}index.html`);
    continue;
  }
  const expected = pages
    .filter((rel) =>
      prefix ? rel.startsWith(prefix) && !PL_ONLY.includes(rel.slice(prefix.length)) : !rel.startsWith('pl/'),
    )
    .map((rel) => base.replace(/\/$/, '') + pathOf(rel));
  for (const href of expected)
    if (!nav.includes(`href="${href}"`)) problems.push(`${locale}: sidebar has no link to ${href}`);
}
if (problems.length) {
  console.error(`rendered sidebar is missing pages:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('rendered sidebars link every page (en, pl)');
