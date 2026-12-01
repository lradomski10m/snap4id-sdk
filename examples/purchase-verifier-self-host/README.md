# Self-hosted purchase verifier (example)

Run the purchase verifier on your own Node 22 host or container platform instead of Snap4ID's hosted one: a plain
`node:http` server around `createReceiptHandler` from `@snap4id-sdk/purchase-verifier`. When to choose it, the
configuration files, the unlock key and deployment: [our verifier server](../../docs/src/content/docs/set-up-payments/our-verifier-server.md).

| File | What |
| --- | --- |
| `package.json` | the dependencies: `@snap4id-sdk/purchase-verifier` and `firebase-admin` |
| `server.mjs` | the server; its header lists every environment variable |
| `Dockerfile` | a container image for Cloud Run or any container host |
| `partners/README.md` | what goes in the partner directory (mounted from your secret store) |

## Run it

Copy this folder, run `npm install` in it (the dependencies come from npm), then:

```sh
export PURCHASE_VERIFIER_PARTNERS_DIR=/secrets/partners     # <partner_id>.config.json + <partner_id>.key.json
export PURCHASE_VERIFIER_API_BASE_URL=https://snap4.id
export PURCHASE_VERIFIER_ALLOWED_ORIGINS=https://snap4.id
export PURCHASE_VERIFIER_APP_CHECK_PROJECT_ID=<given by Snap4ID>
node server.mjs                       # PORT, default 8080
curl -s localhost:8080/v1/health      # {"status":"ok","deployment":"production"}
```

Container: build the `Dockerfile` from that folder, mount the partner directory at `/secrets/partners`, terminate TLS
in front. `PURCHASE_VERIFIER_DEPLOYMENT=test` with `PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS=true` also accepts the fake
store's receipts: development only.
