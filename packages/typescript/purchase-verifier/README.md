# @snap4id-sdk/purchase-verifier

Store purchase verification (App Store JWS, Play) and `verifyAndUnlock` over the Partner API, for the partner's own
backend or a self-hosted verifier. Guide and reference on the docs site:
[your own backend](../../../docs/src/content/docs/set-up-payments/your-backend.md),
[our verifier server](../../../docs/src/content/docs/set-up-payments/our-verifier-server.md),
[purchase verifier reference](../../../docs/src/content/docs/reference/purchase-verifier.md).

## API summary

Node 22, no network except the injected unlock client. Entry `.`:

| Export | Purpose |
| --- | --- |
| `verifyReceipt(input, options)` | offline: `{ ok: true, purchase }` or `{ ok: false, code }` (`invalid_receipt`, `binding_mismatch`, `unknown_product`, `environment_not_allowed`) |
| `verifyAndUnlock(request, deps)` | config lookup, `verifyReceipt`, price choice, unlock through `partner-api`, answer mapping |
| `createReceiptHandler(deps)` | framework-neutral HTTP handler (paths, CORS, authentication hook, size limit, schema, logging) |
| `PartnerConfigSchema`, `UnlockKeyRecordSchema`, `VerificationRequestSchema` | the owned formats and the request body |
| `createMemoryConfigSource`, `createFileConfigSource`, `withCache` | partner configuration sources |
| `parseRuntimeConfig(env)` | deployment policy; throws `StartupRefused` for an unsafe production setup |
| `APPLE_ROOT_CA_G3` | the pinned App Store trust anchor |


## Formats

Partner configuration and the unlock key record are strict JSON documents, declared once as Zod schemas and exported as
JSON Schema (generated; a test fails on drift):
[`schema/partner-config.schema.json`](schema/partner-config.schema.json),
[`schema/unlock-key.schema.json`](schema/unlock-key.schema.json),
[`schema/verification-request.schema.json`](schema/verification-request.schema.json). Field rules are in the schemas.

## Develop

From this folder: `npm test` (Vitest), `npm run typecheck`, `npm run build` (`dist/`), `npm run schema` (regenerates
`schema/`).
