# @snap4id-sdk/partner-api

Typed, signed Snap4ID Partner API client (`unlock`, `getJob`) and the `job.paid` webhook verifier, for Node backends.
API summary: `README.md`; reference: the OpenAPI document in `contracts/` (rendered on the docs site under
`/reference/partner-api/`) and `docs/src/content/docs/set-up-payments/your-backend.md`.

Commands (from this folder):

```sh
npm test               # Vitest (signing vectors and the OpenAPI contract from contracts/)
npm run typecheck
npm run build          # dist/ (ESM, CJS, types)
npm run generate       # regenerate src/generated/ from the OpenAPI document
```

Layout: `src/client.ts` (`createPartnerClient`), `src/unlock.ts`, `src/get-job.ts`, `src/webhook.ts`,
`src/transport.ts` (signing per attempt, retries, timeouts), `src/errors.ts`, `src/generated/` (types from OpenAPI),
`tests/`.

Gotchas:

- Server-side only: the Ed25519 private key never goes into an app.
- `npm run smoke` calls a real Snap4ID deployment with a registered key (see `README.md`); never in CI.
- Exported from Snap4ID's source repository: do not edit here (root `CONTRIBUTING.md`).
