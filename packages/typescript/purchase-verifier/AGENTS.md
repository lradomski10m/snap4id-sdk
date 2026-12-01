# @snap4id-sdk/purchase-verifier

App Store (JWS) and Google Play receipt verification, `verifyAndUnlock` and a framework-neutral receipt handler, for
Node. API summary: `README.md`; reference: `docs/src/content/docs/reference/purchase-verifier.md`.

Commands (from this folder):

```sh
npm test               # Vitest
npm run typecheck
npm run build          # dist/ (ESM, CJS, types)
npm run schema         # regenerate schema/ (partner config, unlock key, request) after a format change
```

Layout: `src/verify-receipt.ts` (offline checks), `src/verify.ts` (`verifyAndUnlock`), `src/http/`
(`createReceiptHandler`), `src/ios/` and `src/android/` (store formats), `src/config/` (partner configuration sources),
`src/policy/` (deployment policy), `certs/` (the pinned Apple root), `schema/`, `tests/`.

Gotchas:

- Production refuses `xcode` and `test` receipts, and `sandbox` ones unless a sandbox window is open.
- Exported from Snap4ID's source repository: do not edit here (root `CONTRIBUTING.md`).
