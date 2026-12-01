#!/usr/bin/env node
// After `astro build`: links in the llms files (`dist/llms*.txt`) become absolute URLs on the docs site (`DOCS_SITE` +
// `DOCS_BASE`, as in astro.config.mjs), so an agent reading one file can fetch any page it links to. The llms plugin
// writes them site-relative (`](/test/fake-store/)`).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function absoluteLinks(text, siteUrl) {
  const root = siteUrl.replace(/\/?$/, '/');
  // Markdown links and bare `<a href>`s with a root-relative target (not `//host`).
  return text
    .replace(/\]\(\/(?!\/)([^)\s]*)\)/g, (_, path) => `](${root}${path})`)
    .replace(/href="\/(?!\/)([^"]*)"/g, (_, path) => `href="${root}${path}"`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  const site = process.env.DOCS_SITE ?? 'http://localhost:4321';
  const base = process.env.DOCS_BASE ?? '/';
  const root = new URL(base.replace(/\/?$/, '/'), site).toString();
  // The plugin already prefixes the base path to links: strip it once so it is not doubled.
  const basePath = base.replace(/\/?$/, '/');
  for (const name of readdirSync(dist).filter((n) => /^llms.*\.txt$/.test(n))) {
    const file = join(dist, name);
    let text = readFileSync(file, 'utf8');
    if (basePath !== '/') text = text.split(`](${basePath}`).join('](/');
    writeFileSync(file, absoluteLinks(text, root));
    console.log(`absolute links: ${name}`);
  }
}
