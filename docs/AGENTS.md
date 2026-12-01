# Docs site

The Snap4ID partner docs (Astro Starlight; English, Polish under `src/content/docs/pl/`), the agent context partners install in
their projects (`../agent-context/`, copied into the site's public folder by `scripts/sync-agent-context.mjs`) and
`llms.txt` / `llms-full.txt` (generated at build). Overview: `README.md`.

Commands (repository root; Node 22.23.4 or later):

```sh
npm run docs:dev       # http://localhost:4321
npm run docs:build     # docs/dist/; fails on a broken internal link
npm run docs:test      # the generated reference pages are up to date
```

Layout: `src/content/docs/` (pages; a site path `/test/fake-store/` is `src/content/docs/test/fake-store.md`),
`src/content/docs/pl/` (Polish), `src/sidebar.mjs` (navigation), `scripts/` (reference generator), `public/`.

Gotchas:

- The pages are written for partners: they link site-absolute (`/test/app-store/`), not to repository files.
- Pages under `src/content/docs/reference/` marked as generated come from `scripts/generate-reference.mjs`; do not edit them by hand.
- `../agent-context/AGENTS.md` is for a partner's own project, not for this repository.
