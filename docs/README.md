# Docs site

The Snap4ID partner docs (Astro Starlight), English with Polish under `/pl/`, plus the agent context for coding
agents (`../agent-context/`, copied into the site's public folder at build) and `llms.txt` / `llms-full.txt` (generated at build).

```sh
npm run docs:dev      # from the repository root, http://localhost:4321
npm run docs:build    # docs/dist/; fails on a broken internal link
npm run --workspace docs test   # fails when a generated reference page is stale
```

Node 22.23.4 or later. The reference pages under `src/content/docs/reference/` marked as generated come from
`scripts/generate-reference.mjs` (the bridge schemas, the code tables and the OpenAPI document). `DOCS_SITE` and
`DOCS_BASE` set the public URL (the Pages workflow sets them).
