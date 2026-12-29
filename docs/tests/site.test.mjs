// Site rules that the Astro build does not check by itself. Run by `npm run --workspace docs-site test`.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PL_ONLY, sourceHash } from '../src/i18n.mjs';
import { remarkBaseLinks } from '../src/remark-base-links.mjs';
import { sidebar } from '../src/sidebar.mjs';

const site = fileURLToPath(new URL('..', import.meta.url));
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
const pages = files(join(site, 'src/content/docs')).filter((p) => p.endsWith('.md') || p.endsWith('.mdx'));
// Served files: public/ (minus the gitignored agent-context copy) and the agent context at the repository root.
const agentContext = join(site, '../agent-context');
const served = [
  ...files(join(site, 'public')).filter((p) => !relative(site, p).startsWith('public/agent-context/')),
  ...files(agentContext),
];
const docsDir = join(site, 'src/content/docs');
// Content page → its site path: `integrate/react-native/index.md` → `/integrate/react-native/`, `index.md` → `/`.
const pathOf = (page) => {
  const rel = relative(docsDir, page)
    .replace(/\.mdx?$/, '')
    .replace(/(^|\/)index$/, '');
  return rel ? `/${rel}/` : '/';
};
const isPolish = (page) => relative(docsDir, page).startsWith('pl/');
const englishPages = pages.filter((p) => !isPolish(p));
const polishPages = pages.filter(isPolish);
const sitePaths = new Set(englishPages.map(pathOf));
const allPaths = new Set(pages.map(pathOf));

test('the base prefix applies to site-absolute links only', () => {
  const tree = {
    type: 'root',
    children: [
      { type: 'link', url: '/guides/testing/', children: [] },
      { type: 'link', url: 'https://snap4.id/', children: [] },
      { type: 'link', url: '#anchor', children: [] },
      { type: 'link', url: '//cdn.example/x', children: [] },
      { type: 'definition', url: '/sdk/already/' },
    ],
  };
  remarkBaseLinks('/sdk/')()(tree);
  assert.deepEqual(
    tree.children.map((n) => n.url),
    ['/sdk/guides/testing/', 'https://snap4.id/', '#anchor', '//cdn.example/x', '/sdk/already/'],
  );
  const root = { type: 'root', children: [{ type: 'link', url: '/a/', children: [] }] };
  remarkBaseLinks('/')()(root);
  assert.equal(root.children[0].url, '/a/');
});

test('every page names what it documents', () => {
  for (const page of pages) {
    const front = readFileSync(page, 'utf8').split('\n---')[0];
    assert.match(front, /^documents: \[[a-z-]+(, [a-z-]+)*\]$/m, `${relative(site, page)}: no \`documents\` list`);
  }
});

test('public docs name no Snap4ID origin other than production', () => {
  // Hosts under snap4.id / snap4id.com other than the production origin, and Hosting sites, never appear (owner rule:
  // public docs name only https://snap4.id and the docs site https://sdk.snap4.id; tools/check_leaks.py catches internal identifiers).
  const other = /https?:\/\/(?!(?:sdk\.)?snap4\.id[/"'`)\s>]|(?:sdk\.)?snap4\.id$)[a-z0-9.-]*snap4[a-z0-9.-]*/gi;
  for (const file of [...pages, ...served]) {
    const hits = readFileSync(file, 'utf8').match(other) ?? [];
    assert.deepEqual(hits, [], `${relative(site, file)}: non-production Snap4ID origin`);
  }
});

test('agent skills have a name matching their folder and a description', () => {
  const skills = served.filter((p) => p.endsWith('SKILL.md'));
  assert.ok(skills.length >= 3);
  for (const skill of skills) {
    const text = readFileSync(skill, 'utf8');
    const folder = skill.split('/').at(-2);
    assert.match(text, new RegExp(`^---\\nname: ${folder}\\ndescription: .{20,}\\n---\\n`), relative(site, skill));
  }
});

test('the sidebar lists every page exactly once, and only pages that exist', () => {
  const slugs = [];
  const walk = (items) => {
    for (const item of items) {
      if (typeof item === 'string') slugs.push(item);
      else if (item.slug !== undefined) slugs.push(item.slug);
      if (item.items) walk(item.items);
    }
  };
  walk(sidebar([]));
  const listed = slugs.map((slug) => (slug === 'index' ? '/' : `/${slug}/`));
  assert.deepEqual(
    listed.filter((p, i) => listed.indexOf(p) !== i),
    [],
    'listed twice',
  );
  assert.deepEqual(
    listed.filter((p) => !sitePaths.has(p)),
    [],
    'sidebar entries without a page',
  );
  assert.deepEqual([...sitePaths].filter((p) => !listed.includes(p)).sort(), [], 'pages missing from the sidebar');
});

test('every published address still works', () => {
  // The site is public (https://sdk.snap4.id): partners, npm READMEs and agents link to these pages, in both languages.
  // Moving one needs a redirect that keeps working under DOCS_BASE; so far none has moved.
  const published = [
    '/',
    '/try-it/',
    '/overview/glossary/',
    '/choose-your-setup/',
    '/how-it-works/flow/',
    '/how-it-works/payments-and-trust/',
    '/how-it-works/receiving-files/',
    '/how-it-works/delivery-and-recovery/',
    '/how-it-works/privacy-and-consent/',
    '/integrate/web/',
    '/integrate/web/your-backend/',
    '/integrate/web/security/',
    '/integrate/web/reference/',
    '/integrate/react-native/',
    '/integrate/react-native/own-store/',
    '/integrate/react-native/details/',
    '/integrate/native-app/',
    '/integrate/native-app/ios/',
    '/integrate/native-app/android/',
    '/set-up-payments/snap4id-checks/',
    '/set-up-payments/our-verifier-server/',
    '/set-up-payments/your-backend/',
    '/set-up-payments/webhooks/',
    '/customize/theme/',
    '/customize/texts/',
    '/customize/done-screen/',
    '/test/fake-store/',
    '/test/app-store/',
    '/test/google-play/',
    '/test/your-backend/',
    '/go-live/onboarding/',
    '/go-live/checklist/',
    '/go-live/responsibilities/',
    '/reference/component-api/',
    '/reference/bridge-protocol/',
    '/reference/bridge-protocol/messages/',
    '/reference/purchase-verifier/',
    '/reference/errors/',
    '/reference/agent-context/',
    '/help/troubleshooting/',
    '/help/faq/',
  ];
  const all = published.flatMap((path) => [path, `/pl${path}`]);
  assert.deepEqual(
    all.filter((path) => !allPaths.has(path)),
    [],
  );
});

test('every guide ends with a "Next step"', () => {
  const exempt = (path) => path.startsWith('/reference/') || path === '/help/faq/';
  for (const page of pages) {
    if (exempt(pathOf(page).replace(/^\/pl\//, '/'))) continue;
    const text = readFileSync(page, 'utf8').trimEnd();
    const aside = isPolish(page) ? /:::tip\[Następny krok\][\s\S]*:::$/ : /:::tip\[Next step\][\s\S]*:::$/;
    assert.match(text, aside, `${relative(site, page)}: no closing "Next step" aside`);
  }
});

test('links into the generated Partner API reference point at its overview', () => {
  // starlight-openapi pages are invisible to the links validator (astro.config.mjs), so this guards them.
  for (const page of pages) {
    for (const [, link] of readFileSync(page, 'utf8').matchAll(/\]\((\/reference\/partner-api\/[^)]*)\)/g))
      assert.equal(link, '/reference/partner-api/', `${relative(site, page)}: ${link}`);
  }
});

test('the partner AGENTS.md docs map names only existing pages', () => {
  const agents = readFileSync(join(agentContext, 'AGENTS.md'), 'utf8');
  const map = agents.split('## Docs map')[1].split('\n## ')[0];
  const paths = [...map.matchAll(/`(\/[a-z0-9/-]*\/)`/g)].map((m) => m[1]);
  assert.ok(paths.length >= 20);
  for (const path of paths) assert.ok(allPaths.has(path) || path === '/reference/partner-api/', `AGENTS.md: ${path}`);
});

test('the public OpenAPI copy names only production and no internal extensions', () => {
  const doc = JSON.parse(readFileSync(join(site, 'src/openapi/partner-api.json'), 'utf8'));
  assert.deepEqual(
    doc.servers.map((s) => s.url),
    ['https://snap4.id'],
  );
  const keys = [];
  const walk = (value) => {
    if (value && typeof value === 'object')
      for (const [key, item] of Object.entries(value)) (keys.push(key), walk(item));
  };
  walk(doc);
  assert.deepEqual(
    keys.filter((k) => k.startsWith('x-snap4id-') || k === 'vectors'),
    [],
    'internal extensions',
  );
  assert.ok(!/\((?:D|A)\d+\)/.test(JSON.stringify(doc)), 'internal decision numbers');
});

test('every English page has an up-to-date Polish translation', () => {
  // `sourceHash` = SHA-256 prefix of the English page the translation was made from; after updating a translation run
  // `node scripts/stamp-translations.mjs <pl page>` (generated pages are stamped by the generator).
  const polish = new Set(polishPages.map((p) => relative(join(docsDir, 'pl'), p)));
  const problems = [];
  for (const page of englishPages) {
    const rel = relative(docsDir, page);
    if (!polish.has(rel)) {
      problems.push(`${rel}: no Polish page pl/${rel}`);
      continue;
    }
    const expected = sourceHash(readFileSync(page, 'utf8'));
    const front = readFileSync(join(docsDir, 'pl', rel), 'utf8').split('\n---')[0];
    const actual = front.match(/^sourceHash: '?([0-9a-f]+)'?$/m)?.[1];
    if (actual !== expected)
      problems.push(`pl/${rel}: translated from an older English page (sourceHash ${actual}, English is ${expected})`);
  }
  for (const rel of polish)
    if (!englishPages.some((p) => relative(docsDir, p) === rel) && !PL_ONLY.includes(rel))
      problems.push(`pl/${rel}: no English page (add it to PL_ONLY in src/i18n.mjs if intended)`);
  assert.deepEqual(problems, []);
});

test('Polish pages link to Polish pages', () => {
  // English-only targets: the Partner API reference, the llms files and the agent context.
  const englishOnly = /^\/(?:reference\/partner-api\/|llms|agent-context\/)/;
  for (const page of polishPages) {
    for (const [, link] of readFileSync(page, 'utf8').matchAll(/\]\((\/[^)\s]*)\)/g)) {
      if (englishOnly.test(link)) continue;
      assert.ok(link.startsWith('/pl/'), `${relative(site, page)}: ${link} is an English page`);
      assert.ok(allPaths.has(link.split('#')[0]), `${relative(site, page)}: ${link} does not exist`);
    }
  }
});
