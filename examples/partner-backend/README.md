# partner-backend

An example partner backend for Snap4ID. It shows the three things a backend does when a host app sells Snap4ID photos
through the App Store or Google Play:

- `POST /purchases`: the app sends the store receipt; the backend verifies it offline (`verifyReceipt`), picks the price
  to report (`choosePrice`) and unlocks the Snap4ID job with a signed Partner API call (`partner-api`). It is the
  receiving end of the partner app's backend trust mode.
- `POST /webhooks/snap4id`: Snap4ID tells the backend a job was paid (`job.paid`). The backend verifies the signature on
  the raw body, dedupes on `event_id` and copies the job's files.
- Recovery at start and every 10 minutes: purchases whose unlock did not get through are unlocked again, files that did
  not copy are copied again.

It is written to be copied: plain `node:http`, no framework, no database. Comments mark where your framework, your user
authentication, your database and your refund process go. Licence: Apache-2.0.

## Run it against the fake page

From the repository root, in three terminals. The fake page (`tools/fake-snap4id-page` in the SDK repository) is the stand-in Snap4ID page on `:8090`; it creates the
test keys in `.local/test-keys/` and sends the `job.paid` webhook to the URL in `FAKE_SNAP4ID_WEBHOOK_URL`.

```sh
FAKE_SNAP4ID_WEBHOOK_URL=http://127.0.0.1:8012/webhooks/snap4id npm run fake-page

SNAP4ID_API_BASE_URL=http://127.0.0.1:8090 \
SNAP4ID_PARTNER_ID=test-backend \
SNAP4ID_KEY_ID="$(node -p "require('./.local/test-keys/key-ids.json').partner")" \
SNAP4ID_PRIVATE_KEY_FILE=.local/test-keys/partner.ed25519.private.pem \
PARTNER_CONFIG_FILE=examples/partner-backend/config/fake-page.partner.json \
ACCEPT_TEST_RECEIPTS=1 \
npm run --workspace examples/partner-backend dev
```

`GET http://127.0.0.1:8012/health` answers `{ "ok": true, "partnerId": "test-backend" }`. The partner app (backend
trust variant) posts to `http://127.0.0.1:8012/purchases` (`http://10.0.2.2:8012` from an Android emulator).

`config/fake-page.partner.json` is the only configuration file in the repository: the partner id, the app's product ids
and the allowed environments. It holds no secret.

## Environment

Read once at start. A missing or invalid value stops the process with
`partner-backend refused to start: <VARIABLE>: <reason>`; the reason never contains a secret.

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `SNAP4ID_API_BASE_URL` | yes | | `https://…`, or `http://127.0.0.1…` / `http://localhost…` for local runs |
| `SNAP4ID_PARTNER_ID` | yes | | your partner id; must equal `partner_id` in the partner configuration |
| `SNAP4ID_KEY_ID` | yes | | the key id Snap4ID assigned when you registered the public half of your key |
| `SNAP4ID_PRIVATE_KEY` | one of | | your Ed25519 private key, PKCS #8 PEM text |
| `SNAP4ID_PRIVATE_KEY_FILE` | one of | | path to that PEM (set exactly one of the two) |
| `PARTNER_CONFIG_FILE` | yes | | JSON in the purchase verifier's partner configuration format: your apps, product ids, Play public key, allowed environments |
| `ACCEPT_TEST_RECEIPTS` | no | `0` | `1` accepts fake receipts (test deployments only; refused against `https://snap4.id`) |
| `PORT` | no | `8012` | listen port |
| `HOST` | no | `127.0.0.1` | interface (`0.0.0.0` behind your own proxy) |
| `DATA_DIR` | no | `.local/partner-backend` | state file and copied files |
| `RECOVERY_INTERVAL_MS` | no | `600000` | recovery interval, at least 10000 |

Keys come from the environment only; nothing in this repository holds one. The unlock needs the private key of the
Ed25519 pair whose public half you registered with Snap4ID.

## `POST /purchases`

Body: `{ jobId, paymentRef, receipt, price? }` (the receipt and price are the embed protocol's). Answers:

| Status | Body | When |
| --- | --- | --- |
| `200` | `{ unlocked: true, transactionId, orderCode }` | unlocked now, or earlier (a repeat is answered from the record) |
| `400` | `invalid_request` | the body is not valid |
| `400` | `invalid_receipt`, `binding_mismatch`, `unknown_product`, `environment_not_allowed` | the receipt did not verify; nothing was sent to Snap4ID |
| `400` | `payment_ref_mismatch`, `unknown_product`, `environment_not_allowed` | Snap4ID refused the unlock fields |
| `404` | `not_found` | Snap4ID does not know the job for this partner |
| `409` | `already_paid` | the job was paid by another transaction; the purchase is recorded as `refund_due` |
| `409` | `transaction_already_used`, `job_not_payable` | see the Partner API errors |
| `502` | `unlock_failed` | Snap4ID unreachable (the purchase stays `unlock_pending` and recovery retries), or an answer outside the contract |

The app maps `409 already_paid` to `AlreadyPaidError`; any other non-`200` rejects its `onVerifyPurchase`.

### Refunds

When Snap4ID answers `already_paid`, the customer was charged by the store for a job that another purchase had already
paid. The backend records the purchase once as `refund_due` in `state.json` and logs one `REFUND DUE` line; that line
(`src/purchases.ts`, `markRefundDue`) is where your refund process plugs in. App Store refunds are not
server-initiated: the customer asks Apple, or you point them to it. Google Play refunds can be issued through the Play
Developer API.

## Before production

- Replace the JSON state file (`src/state.ts`) with your database.
- Put your framework and your user authentication in front of `POST /purchases` (`src/server.ts`): is this your user,
  and may they buy for this job.
- Set `ACCEPT_TEST_RECEIPTS=0`; a production partner configuration lists no `xcode` or `test` environment.
- Keep the key in your secret manager and hand it over as `SNAP4ID_PRIVATE_KEY`.

## `POST /webhooks/snap4id`

Snap4ID sends `job.paid` here when a job is paid. The rules a receiver must follow:

- Verify the **raw body** before parsing anything (`client.verifyWebhook({ headers, rawBody })`). A body re-serialised by
  a framework's JSON parser no longer verifies.
- Answer `2xx` fast and dedupe on `event_id`: delivery is at-least-once, retried for 72 hours. This backend records the
  event before answering and copies the files after.
- Answer `401` for a bad delivery, never `410`: `410` tells Snap4ID to stop delivering to this URL for good.

| Status | Body | When |
| --- | --- | --- |
| `200` | `{ eventId, duplicate: false }` | verified and new: recorded, files copied after the answer |
| `200` | `{ eventId, duplicate: true }` | verified, `event_id` already recorded: nothing processed |
| `401` | `{ error: 'unauthorized', reason }` | any verification failure |
| `503` | `{ error: 'keys_unavailable' }` | the webhook keys could not be fetched |

Express translation: use `express.raw({ type: 'application/json' })` on this one route so `req.body` is the raw
`Buffer`, pass `req.headers` and that buffer to `handleWebhook`, and send the reply's status and body.

## Files and recovery

Files are copied to `{DATA_DIR}/files/{jobId}/{filename}` through a temp file, so a partial download never becomes the
final file; present files are skipped; a `filename` that is not a plain file name is refused. The links die with the job:
30 days in production, 7 on DEV. Copy early.

Recovery runs at start and every `RECOVERY_INTERVAL_MS`, one run at a time: pending purchases are unlocked again
(`already_paid` becomes `refund_due`), unpaid jobs are left alone, files that failed are copied again, and jobs that are
gone (`404`) or past `expires_at` are marked `expired` and never asked for again.

## Fake page and Snap4ID

| Target | `SNAP4ID_API_BASE_URL` | `SNAP4ID_PARTNER_ID` | key | `PARTNER_CONFIG_FILE` |
| --- | --- | --- | --- | --- |
| Fake page | `http://127.0.0.1:8090` | `test-backend` | `.local/test-keys/partner.ed25519.private.pem`, id from `.local/test-keys/key-ids.json` | `config/fake-page.partner.json` |
| Pre-production / production | the Snap4ID origin you were given (production: `https://snap4.id`) | your partner id | your registered key | your partner configuration |

## Layout

`src/config.ts` environment, `src/state.ts` state file, `src/server.ts` router, `src/purchases.ts`, `src/webhook.ts`,
`src/files.ts`, `src/recovery.ts`, `src/main.ts` start-up. Tests (`tests/`, `npm run --workspace
examples/partner-backend test`) run the real server on an ephemeral port with a fake Partner API client.
