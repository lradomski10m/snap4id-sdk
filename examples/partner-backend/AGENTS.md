# Example: partner backend (node:http)

`POST /purchases` (verify a receipt, unlock the job), the `job.paid` webhook, file copy and recovery. How to run it
against the fake page and every setting: `README.md`. Concepts: `docs/src/content/docs/set-up-payments/your-backend.md`.

Commands (from this folder):

```sh
npm test               # Vitest
npm run typecheck
npm run dev            # needs the environment from README.md ("Run it against the fake page")
```

Layout: `src/main.ts` (start-up), `src/config.ts` (environment), `src/server.ts` (routes), `src/purchases.ts`,
`src/webhook.ts`, `src/files.ts`, `src/recovery.ts`, `src/state.ts` (a JSON file standing in for your database),
`config/fake-page.partner.json` (the only configuration, no secret), `tests/`.

Gotchas:

- Start the fake page with `FAKE_SNAP4ID_WEBHOOK_URL=http://127.0.0.1:8012/webhooks/snap4id` so it sends the webhook.
- The test keys come from `.local/test-keys/` at the repository root, written by the fake page on its first start.
- Verify webhooks on the raw body; never answer `410` to a failed verification.
