# Example: self-hosted purchase verifier

A `node:http` server around `createReceiptHandler` from `@snap4id-sdk/purchase-verifier`, plus a `Dockerfile`. How to
run it: `README.md`; configuration, keys and deployment: `docs/src/content/docs/set-up-payments/our-verifier-server.md`.

Layout: `server.mjs` (the server; environment variables in its header), `Dockerfile`, `partners/README.md` (what goes
in the partner directory). Not a workspace: it has no `package.json`; copy the folder next to one that lists
`@snap4id-sdk/purchase-verifier` and `firebase-admin`.

Gotchas:

- Partner configuration and the unlock key are mounted at runtime from your secret store, never baked into the image.
- `PURCHASE_VERIFIER_DEPLOYMENT=test` with `PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS=true` accepts fake receipts:
  development only.
