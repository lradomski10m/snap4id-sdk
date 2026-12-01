// Partner docs (Astro Starlight). Built in CI with `npm run docs:build`; exported to the public SDK repository as
// docs/. `DOCS_SITE` / `DOCS_BASE` are set by the publishing workflow (GitHub Pages); the defaults serve locally.
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import { defineConfig } from 'astro/config';
import starlightLinksValidator from 'starlight-links-validator';
import starlightLlmsTxt from 'starlight-llms-txt';
import starlightOpenAPI, { openAPISidebarGroups } from 'starlight-openapi';
import { remarkBaseLinks } from './src/remark-base-links.mjs';
import { sidebar } from './src/sidebar.mjs';

// The public SDK repository: this site is exported to its docs/ folder (GitHub Pages).
const repo = 'https://github.com/lradomski10m/snap4id-sdk';
const site = process.env.DOCS_SITE ?? 'http://localhost:4321';
const base = process.env.DOCS_BASE ?? '/';
const url = (path) => new URL(base.replace(/\/?$/, '/') + path.replace(/^\//, ''), site).toString();

// Sets the right-hand table of contents open or collapsed before the first paint (see src/components/PageSidebar.astro):
// the reader's last choice, else open only on wide screens.
const tocState = `(function(){var d=document.documentElement,w=matchMedia('(min-width: 90rem)').matches?'open':'collapsed';try{var s=localStorage.getItem('s4-toc');if(s==='open'||s==='collapsed')w=s}catch(e){}d.dataset.s4Toc=w})();`;

export default defineConfig({
  site,
  base,
  markdown: { remarkPlugins: [remarkBaseLinks(base)] },
  integrations: [
    // Client-side Mermaid (no server render, no browser needed in CI); follows Starlight's light/dark theme.
    mermaid({ theme: 'neutral', autoTheme: true }),
    starlight({
      title: { en: 'Snap4ID for partners', pl: 'Snap4ID dla partnerów' },
      logo: { src: './src/assets/snap4id-logo.png', alt: 'Snap4ID' },
      favicon: '/favicon.png',
      description:
        'Embed Snap4ID ID-photo capture, processing and delivery in your mobile app: the WebView and bridge model, the React Native component, store payments, the Partner API and webhooks.',
      // English at the root (default), Polish under /pl/. Every English page has a Polish counterpart
      // (tests/site.test.mjs); the Partner API pages from starlight-openapi are English only.
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        pl: { label: 'Polski', lang: 'pl' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: repo }],
      customCss: ['./src/styles/brand.css'],
      head: [{ tag: 'script', content: tocState }],
      plugins: [
        // The Partner API reference, rendered at build time from the public OpenAPI copy the generator writes.
        starlightOpenAPI([
          {
            base: 'reference/partner-api',
            schema: './src/openapi/partner-api.json',
            sidebar: { label: 'Partner API', collapsed: true, operations: { badges: true } },
          },
        ]),
        // Pages injected by starlight-openapi are invisible to the validator; tests/site.test.mjs checks that content
        // links into the Partner API reference only to its overview.
        starlightLinksValidator({
          exclude: ({ link }) =>
            link.slice(base.replace(/\/+$/, '').length).startsWith('/reference/partner-api/') ||
            link.startsWith('/reference/partner-api/'),
        }),
        starlightLlmsTxt({
          projectName: 'Snap4ID partner SDK',
          details: [
            `- Source, examples and issues: ${repo}`,
            '- Model: your app shows the Snap4ID page (`https://snap4.id/embed/{partnerId}`) in a WebView, answers its bridge messages and sells the photo through the App Store or Google Play. React Native apps use `@snap4id-sdk/app-embed`, which does all of that; any other native app (iOS, Android, Flutter) implements the bridge protocol of `@snap4id-sdk/embed-protocol`.',
            '- Who checks the purchase (always a server, never the app): Snap4ID checks (the partner sends Snap4ID its bundle id, package name, product ids, Play licensing key and accepted environments; no server needed), or the partner checks, on our ready-made verifier server (configuration only) or in its own backend (optionally with `@snap4id-sdk/purchase-verifier`, then the Partner API `unlock` via `@snap4id-sdk/partner-api`). Protocol trust mode: `verifier` for the first two, `backend` for the own backend.',
            '- Polish docs: every page also exists under `/pl/` (for example `/pl/integrate/react-native/`); the Partner API reference is English only. These llms files and the agent context cover the English pages.',
            '- The only Snap4ID origin is `https://snap4.id`. Partner ids, product ids and keys come from Snap4ID onboarding.',
            '- Rules agents most often get wrong: bind every purchase to the page `paymentRef`; finish a store purchase only after the job is unlocked (`onConfirmPurchase`); make `onCompleted` / `job.completed` and webhook handling idempotent; verify webhooks on the raw body; never answer `410` to a failed webhook verification; refund every `duplicate_purchase`.',
          ].join('\n'),
          promote: ['index*', 'choose-your-setup*', 'how-it-works/**', 'integrate/**', 'set-up-payments/**'],
          optionalLinks: [
            {
              label: 'AGENTS.md for partner projects',
              url: url('/agent-context/AGENTS.md'),
              description:
                'drop-in coding-agent instructions; skills under agent-context/skills/<name>/SKILL.md; per-agent install steps (Claude Code plugin, Codex, Antigravity, Cursor) on /reference/agent-context/',
            },
          ],
        }),
      ],
      components: {
        PageTitle: './src/components/PageTitle.astro',
        LanguageSelect: './src/components/LanguageSelect.astro',
        PageSidebar: './src/components/PageSidebar.astro',
        TwoColumnContent: './src/components/TwoColumnContent.astro',
      },
      sidebar: sidebar(openAPISidebarGroups),
    }),
  ],
});
