# @snap4id-sdk/partner-api

Typed, signed client for the Snap4ID Partner API (Ed25519 canonical requests, `unlock`, `GET job`) and `job.paid`
webhook verifier, for Node backends. Guide and reference on the docs site:
[your backend](../../../docs/src/content/docs/backend/index.md) (keys, reading a photo, copying the files), the unlock for
[an app](../../../docs/src/content/docs/set-up-payments/your-backend.md) and for
[a website](../../../docs/src/content/docs/integrate/web/your-backend.md),
[webhooks](../../../docs/src/content/docs/set-up-payments/webhooks.md), the Partner API reference (rendered from the
OpenAPI document in the repository's `contracts/`) and the
[error codes](../../../docs/src/content/docs/reference/errors.md).

## Usage

Server-side only (Node 22). The private key never leaves your backend.

```ts
import { createPartnerClient, isPartnerApiError } from '@snap4id-sdk/partner-api';

const snap4id = createPartnerClient({
  baseUrl: 'https://snap4.id', // a path prefix is kept
  partnerId: 'acme',
  keyId: 'acme-2026-11',
  privateKey: process.env.SNAP4ID_PARTNER_KEY_PEM!, // Ed25519, PKCS#8 PEM; checked here, at start-up
});

// After your own store verification: unlock the job (idempotent per job + transaction).
const unlocked = await snap4id.unlock(jobId, {
  payment_ref, transaction_id, product_id, platform: 'ios', environment: 'production',
  price: { amount_minor: 999, currency: 'USD' }, price_source: 'store', // optional, both or neither
});

// A photo made on your website: no product, and `transaction_id` is your own id of the grant (one grant, one photo).
await snap4id.unlock(jobId, { payment_ref, platform: 'web', transaction_id: 'grant-8841', environment: 'production' });

// See "Unlocking from your website" below for the code around this call.

// Recovery: the job's state and, once paid, its files (signed links valid until `expires_at`).
const job = await snap4id.getJob(jobId);
```

Every request is signed per attempt (fresh `x-request-id` / `x-timestamp`, same body bytes), sent with
`redirect: 'manual'` and a per-attempt timeout (`timeoutMs`, 10 s), and retried on `5xx`, timeouts and network failures
(`retry`: 4 attempts, equal-jitter backoff from 250 ms to 4 s). Pass `{ signal }` as the last argument to abort.
Partners with their own HTTP stack can sign with the re-exported `signRequest` / `canonicalPartnerRequest`.

### Unlocking from your website

[`examples/web-unlock.ts`](examples/web-unlock.ts) is the code around a web unlock: one file, no framework, to copy into
your backend. It keeps a grant from being spent twice or lost when the user opens two tabs, a server crashes or an answer
gets lost, and it checks that the request came from your own page.

### Errors

`unlock` and `getJob` throw a `PartnerApiError` subclass; test with `isPartnerApiError(e, 'already_paid')` or the
`code` field. `requestId` is the last attempt's `x-request-id`: quote it to Snap4ID support.

| `code` | When | What to do |
| --- | --- | --- |
| `unauthorized` (401) | signature, key, partner or clock problem | check key id, key and clock; never retried |
| `not_found` (404) | no such job, or another partner's job | the job id is wrong for you |
| `invalid_request`, `payment_ref_mismatch`, `unknown_product`, `environment_not_allowed` (400) | refused input | fix the input or the partner config |
| `invalid_platform` (400) | `web` for a photo made in an app, or the reverse | send the platform the photo was made on |
| `transaction_already_used` (409) | the transaction is bound to another job | do not deliver this job for it; on `web`, wait a second and try once more first |
| `already_paid` (409) | job paid by a different transaction | in an app: **refund** this purchase; on `web`: the grant is free again |
| `job_not_payable` (409) | job not waiting for a host payment | do not charge |
| `server_error`, `timeout`, `network` | retries exhausted (`retryable: true`) | keep the purchase and retry later (a repeat of a success answers `200`) |
| `aborted` | your `signal` fired | — |
| `invalid_response`, `unexpected_response` | answer outside the contract | report it (with `requestId`) |
| `invalid_argument` | bad options or input; nothing was sent | fix the call |

## Receiving the `job.paid` webhook

```ts
import express from 'express';

// The RAW body: never let a JSON body parser touch this route (a re-serialised body does not verify).
app.post('/webhooks/snap4id', express.raw({ type: '*/*' }), async (req, res) => {
  const result = await snap4id.verifyWebhook({ headers: req.headers, rawBody: req.body });
  if (!result.ok) {
    res.status(result.reason === 'keys_unavailable' ? 503 : 401).end(); // never 410 here
    return;
  }
  if (await alreadyProcessed(result.event.event_id)) {
    res.status(200).json({ duplicate: true }); // at-least-once delivery
    return;
  }
  // `payment` is 'partner' (your unlock) or 'snap4id' (paid to Snap4ID; then `payment_ref` is null).
  await markPaid(result.event.job_id, result.event.payment); // then e.g. getJob to copy the files
  await rememberProcessed(result.event.event_id);
  res.status(200).end();
});
```

Without a client: `createWebhookVerifier({ keysUrl: 'https://…/api/v1/partner/webhook-keys' })` (or `{ keys }` for
fixed keys) gives a long-lived verifier; `verifyWebhook({ headers, rawBody, keysUrl | keys })` is the one-shot form.

The check: well-formed headers, a known key id, `|now − x-timestamp| ≤ 5 min`, the Ed25519 signature over the raw
body, then a valid `job.paid` event. Keys are fetched from `GET /api/v1/partner/webhook-keys` and cached. Answer `2xx`
after processing (dedupe on `event_id`), `503` for `keys_unavailable`, `401` for any other failure, and **never `410`**
to a failed verification; the full receiver rules are on the
[webhooks](../../../docs/src/content/docs/set-up-payments/webhooks.md) page.

## Smoke against a Snap4ID deployment

Not in CI (needs a registered key; the key file is read, nothing is written). `PARTNER_API_BASE_URL` is the Snap4ID
origin you were given (production: `https://snap4.id`):

```sh
PARTNER_API_BASE_URL=<snap4id origin> PARTNER_ID=… PARTNER_KEY_ID=… \
PARTNER_PRIVATE_KEY_FILE=<your private key .pem> SMOKE_JOB_ID=… \
npm run smoke    # from this folder
```

Optional: `SMOKE_FOREIGN_JOB_ID` (expects `not_found`); `SMOKE_PAYMENT_REF`, `SMOKE_TRANSACTION_ID`,
`SMOKE_PRODUCT_ID` (+ `SMOKE_PLATFORM`, `SMOKE_ENVIRONMENT`, default `test`) add the unlock assertions. One `ok` / `FAIL`
line per assertion; exit 0 / 1.

## Develop

From this folder: `npm test` (Vitest), `npm run typecheck`, `npm run build` (`dist/`), `npm run generate` (types
from the OpenAPI document).
