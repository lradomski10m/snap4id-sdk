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
        'Your users take a compliant ID or passport photo inside your mobile app or website: guides for both, payments, the Partner API and webhooks.',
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
            '- One product, two forms: the Snap4ID page (`https://snap4.id/embed/{partnerId}`) inside a mobile app or inside a website. In both, only a server unlocks a photo, never the app or the browser. First find out which form the project needs; the pages of the other form do not apply.',
            '- Mobile app: start at `/choose-your-setup/`. The app shows the page in a WebView and sells the photo through the App Store or Google Play. React Native apps use `@snap4id-sdk/app-embed`, which does all of that; any other native app (iOS, Android, Flutter) implements the bridge protocol of `@snap4id-sdk/embed-protocol`. A server checks the store receipt: Snap4ID (the partner sends its bundle id, package name, product ids, Play licensing key and accepted environments; no server needed), our ready-made verifier server run by the partner, or the partner\u2019s own backend (optionally with `@snap4id-sdk/purchase-verifier`). Protocol trust mode: `verifier` for the first two, `backend` for the last.',
            '- Website: start at `/integrate/web/`. One script (`https://snap4.id/web-embed/v1.js`, or npm `@snap4id-sdk/web-embed` with a React component) shows the page in an iframe: in its own window, inline, or inline in your own dialog. Either the partner server unlocks the photo with a signed call (`platform: "web"`), or the user pays Snap4ID in the page.',
            '- Both: `@snap4id-sdk/partner-api` on the server unlocks and reads photos and verifies the `job.paid` webhook (`/backend/`). Files and links live 30 days: copy them.',
            '- Polish docs: every page also exists under `/pl/` (for example `/pl/choose-your-setup/`); the Partner API reference is English only. These llms files and the agent context cover the English pages.',
            '- The only Snap4ID origin is `https://snap4.id`. Partner ids, product ids and keys come from Snap4ID onboarding.',
            '- Rules agents most often get wrong, both: the private key stays on the server; make `onCompleted` and webhook handling idempotent; verify webhooks on the raw body; never answer `410` to a failed webhook verification.',
            '- Mobile app: bind every purchase to the page `paymentRef`; finish a store purchase only after the job is unlocked (`onConfirmPurchase`); refund every `duplicate_purchase`.',
            '- Website: `onCompleted` is never proof of payment; one photo credit unlocks one photo, reserved before the call; unlock only a job saved for this user; the unlock endpoint is safe to repeat; on `transaction_already_used` wait and try once more, then treat the credit as used; call `destroy()` when your own dialog closes.',
          ].join('\n'),
          promote: [
            'index*',
            'overview/app-or-website*',
            'how-it-works/**',
            'choose-your-setup*',
            'integrate/react-native/**',
            'integrate/native-app/**',
            'set-up-payments/**',
            'integrate/web/**',
            'backend/**',
          ],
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
