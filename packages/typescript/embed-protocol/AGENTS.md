# @snap4id-sdk/embed-protocol

The embed protocol contract: bridge messages and their JSON Schemas, error codes, receipts and the payment-ref binding,
Partner API request signing and the `job.paid` webhook signature. API summary: `README.md`; reference:
`docs/src/content/docs/reference/bridge-protocol/`.

Commands (from this folder):

```sh
npm test               # Vitest (includes the schema drift check and the signing vectors in contracts/)
npm run typecheck
npm run build          # dist/ (ESM, CJS, types); other workspaces import the built package
npm run schema         # regenerate schema/ after a message change
```

Layout: `src/index.ts` (entry `.`), `src/page-client.ts` (entry `./page`, browser), `src/node.ts` + `src/node/`
(entry `./node`: signing, test keys), `schema/` (generated JSON Schemas), `tests/`.

Gotchas:

- Message type names come from this package; never write them as string literals elsewhere.
- After a change here, `npm run build` before running the fake page or the examples (they resolve `dist/`).
- Exported from Snap4ID's source repository: do not edit here (root `CONTRIBUTING.md`).
