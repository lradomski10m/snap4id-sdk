# Fake Snap4ID page

A local stand-in for Snap4ID's embed page, verifier and Partner API on `:8090`, for testing apps and backends without
an account. Run, partners, controls, environment and endpoints: `README.md`. How partners test with it:
`docs/src/content/docs/test/fake-store.md`.

Commands (from this folder; `npm run fake-page` at the repository root also builds the packages first):

```sh
npm run dev            # build the page bundle, then serve http://127.0.0.1:8090
npm test               # build, then Vitest
npm run typecheck
```

Layout: `src/server/` (HTTP server: jobs, verifier stand-in, Partner API stand-in, webhooks), `src/page/` (the browser
page: bridge and controls), `public/`, `tests/`.

Gotchas:

- State and throwaway test keys live in `.local/` at the repository root (`SNAP4ID_LOCAL_DIR`); delete it, or
  `POST /test/reset`, to start clean.
- It imports `@snap4id-sdk/embed-protocol` and `@snap4id-sdk/partner-api` from their `dist/`: build the packages
  after changing them (`npm run build:packages` at the root).
- A phone on the same network needs `FAKE_SNAP4ID_HOST=0.0.0.0`.
