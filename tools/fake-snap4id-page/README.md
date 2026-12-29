# Fake Snap4ID page

A local stand-in for Snap4ID's embed mode, for testing your app or website and your backend without a Snap4ID account:
the page your app or website embeds, the website script, a fake purchase verifier and a fake Partner API, in one small
server. It runs no image
processing and takes no payment: any photo is accepted, and a job is paid only through the verifier stand-in or a
signed Partner API unlock. It accepts the fake store's receipts (`kind: 'fake'`), which Snap4ID production never does.
It is a test tool, not a model of Snap4ID's security.

## Run

From the repository root (Node 22 or later):

```
npm ci                                       # once
npm run fake-page                            # build, then serve http://127.0.0.1:8090
FAKE_SNAP4ID_HOST=0.0.0.0 npm run fake-page  # reachable from a phone on the same network
```

For an app, point it at the fake with the client's `origin` and one of the two built-in app partners (for a website, see
[Websites](#websites)):

| Partner id      | Trust mode | Who checks purchases                                                                     |
| --------------- | ---------- | ---------------------------------------------------------------------------------------- |
| `test-verifier` | verifier   | the page's verifier stand-in (`POST /verifier/v1/receipts`)                              |
| `test-backend`  | backend    | your backend, through the Partner API stand-in (`POST /api/v1/partner/jobs/{id}/unlock`) |

Any other partner id gets the "unavailable" screen. Both app partners sell the product `dev.snap4id.test.photo` on every
platform. Origins: `http://127.0.0.1:8090` (iOS simulator), `http://10.0.2.2:8090` (Android emulator), or the
computer's LAN address (a phone). A development build of your app allows these `http` origins; a release build allows
only the loopback and emulator ones, and only with the client's `allowLocalOrigins: true` (test builds only).

Environment variables:

- `FAKE_SNAP4ID_PORT` (default `8090`), `FAKE_SNAP4ID_HOST` (default `127.0.0.1`).
- `FAKE_SNAP4ID_WEBHOOK_URL`: where `test-backend` and the website partners receive the signed `job.paid` webhook
  (retried with backoff); unset, no webhook is sent.
- `FAKE_SNAP4ID_WEB_ORIGINS`: comma-separated sites that may embed the website partners, replacing the default list.
- `FAKE_SNAP4ID_TLS_CERT`, `FAKE_SNAP4ID_TLS_KEY`: certificate and key files (PEM) to serve HTTPS.
- `FAKE_SNAP4ID_ALLOWED_ENVIRONMENTS`: comma-separated receipt environments the unlock accepts, default
  `production,sandbox,xcode,test`.
- `SNAP4ID_LOCAL_DIR`: the state folder, default `.local/` in the repository root. Jobs are kept in
  `.local/fake-snap4id/jobs.json` and survive a restart.
- `SNAP4ID_EMBED_TEST_KEYS_DIR`: the test keys, default `.local/test-keys/` (generated on first start). Your backend
  signs Partner API calls with `partner.ed25519.private.pem` from there, key id in `key-ids.json`; the webhook is
  signed with the key in `webhook-keyset.json`.

URLs: `/embed/{partnerId}` starts a new job, `/embed/{partnerId}/job/{jobId}` resumes one (a paid job re-sends the
completion, an unpaid one re-sends the purchase request). Add `?auto=1` to run create, process and purchase request
by itself, and to pay and complete after a successful purchase result, with no taps. A plain browser shows "Open this
in the app": the page needs the host bridge of the embed component.

## Websites

The website script is served at `http://localhost:8090/web-embed/v1.js`:

```html
<script src="http://localhost:8090/web-embed/v1.js" async></script>
<div data-snap4id="test-web-partner" data-unlock-url="/api/photo/unlock"></div>
```

| Partner id            | What it plays                                                                          |
| --------------------- | -------------------------------------------------------------------------------------- |
| `test-web-partner`    | your site decides: your backend unlocks with `platform: 'web'`                         |
| `test-web-snap4id`    | the user pays: "Pay (test)" or "Pay, declined (test)", no money involved               |
| `test-web-other-site` | your site is not allowed: the refusal screen, `onError` `origin_not_allowed`           |
| `test-web-unverified` | the browser cannot be verified: `onError` `verification_failed`, "Try again" passes   |

Any other id refuses with `embed_unavailable`. The website partners allow `http` and `https` on `127.0.0.1` and
`localhost`, ports 8013 and 8014; name your own with `FAKE_SNAP4ID_WEB_ORIGINS`. Serve your site on another host name
than the fake (site on `127.0.0.1`, fake on `localhost`), so the browser treats them as different sites, as in real life.

The page does the same handshake and site check as Snap4ID. It shows "Connecting…" until your site passed. Snap4ID also
sends a `frame-ancestors` header, so there a site that is not listed gets an empty frame and `load_timeout`;
the fake sends no such header. Flow: Create job → Process → Request purchase (or Pay). The photos show once
the job is paid, whenever that happens, also after `pending`. "Check camera" (`btn-check-camera`) tries the iframe's
camera permission; Esc closes a modal window. Other ids: `btn-pay`, `btn-pay-declined`, `btn-try-again`, `refused`.

To test how your backend copes, queue faults for the next unlock calls, one per call:

```sh
curl -X POST http://localhost:8090/test/faults -H 'content-type: application/json' -d '{"faults":[
  {"status":503},
  {"code":"transaction_already_used"},
  {"delayMs":15000},
  {"drop":true}
]}'
```

`status` and `code` answer without unlocking; `delayMs` waits first; `drop` unlocks and closes the connection without an
answer.

## Controls (apps)

Every control has a stable id and a visible label (also its accessible name), so UI tests (Maestro, Detox, XCUITest)
can drive it (in a WebView, Maestro finds them by label). The page is taller than a phone screen: controls below the
fold, e.g. **Back to app** after **Complete**, need a scroll first (Maestro `scrollUntilVisible`). A full run is
Create job → Process → Request purchase → (the app's purchase) → Complete → Back to app:

| Label                                            | Id                           | Sends                                                                                      |
| ------------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------ |
| Photo (file input)                               | `photo-input`                | nothing (any file is accepted, not processed)                                              |
| Create job                                       | `btn-create`                 | `job.created`                                                                              |
| Process                                          | `btn-process`                | `stepChanged`                                                                              |
| Request purchase                                 | `btn-purchase`               | `stepChanged`, `purchase.request` (one per fresh `payment-start` ref, with `storeBinding`) |
| Complete                                         | `btn-complete`               | `job.completed`, `stepChanged` (done)                                                      |
| Send completion again                            | `btn-complete-again`         | `job.completed` (duplicate)                                                                |
| Save / Share                                     | `btn-save` / `btn-share`     | `artifact.save` / `artifact.share`                                                         |
| Step changed: capture, processing, payment, done | `btn-step-*`                 | `stepChanged`                                                                              |
| Can go back (checkbox)                           | `chk-can-go-back`            | `canGoBack`                                                                                |
| Close                                            | `btn-close`                  | `close`                                                                                    |
| Fatal error / Non-fatal error                    | `btn-fatal` / `btn-nonfatal` | `error` (`unsupported_protocol` fatal / `processing_failed` non-fatal)                     |
| Back to app (done screen)                        | `btn-back-to-app`            | `close`                                                                                    |

The page also shows `status`, `job-id`, the done area `done` (file list `files`, or the main photo), and the log of
messages in both directions `messages`. The done screen follows the host's `doneScreen` setting: `all` (every file),
`photo` (main photo), `none` (sends `job.completed`, then `close`).

## Page behaviour in an app (protocol 1.0)

On load the page reads `GET /api/v1/embed/partners/{id}` and always sends `hello` (with `trustMode` from the config; an
unknown partner gets no `trustMode`, then a fatal `embed_unavailable` and an unavailable screen). `purchase.request`
carries the `paymentRef` and `storeBinding` from `payment-start`. A `purchase.result` for the open job is accepted
with or without `replyTo`, keyed on its own `paymentRef` (older refs of the job work; a repeated ref is ignored).
Verifier trust posts the receipt (and `price` when present) to `/verifier/v1/receipts` (`409 already_paid` →
`duplicate_purchase`, other rejections → `unlock_rejected`); backend trust polls `payment-complete`. `job.completed`
is sent only when every deliverable has a link and the job's `expiresAt` (else `artifacts_unavailable` after the
polls), and again on reopening a paid job. The `consent` line shows statistics on only when the host granted it;
marketing is always off. The `host-overrides` line echoes the host's `hello.theme` and `hello.copy` as text, so you
can check what your app sends; the fake page applies neither.

## Endpoints

- `GET /api/v1/embed/partners/{partnerId}`: the partner's embed config.
- `POST /api/jobs` (`partnerId`, `surface`: `app` or `web`), `GET /api/jobs/{id}`, `POST /api/jobs/{id}/process`.
- `POST /api/jobs/{id}/fake-pay` (`outcome`: `paid` or `declined`; website `snap4id` mode, in place of Stripe).
- `GET /web-embed/v1.js`: the website script.
- `POST /test/faults`: see [Websites](#websites).
- `POST /api/jobs/{id}/payment-start` (issues a fresh payment ref and store binding), `.../payment-update`,
  `.../payment-complete` (200 once paid, else 409 `awaiting_unlock`).
- `POST /verifier/v1/receipts`: the purchase verifier stand-in (decodes a receipt, checks its binding to the ref, unlocks).
- Partner API stand-in (contract: `contracts/partner-api.openapi.json`): signed
  `GET /api/v1/partner/jobs/{id}`, signed `POST /api/v1/partner/jobs/{id}/unlock` (idempotent per transaction),
  unsigned `GET /api/v1/partner/webhook-keys`.
- `GET /files/{jobId}/{filename}?expires=<epoch ms>&sig=` (410 once expired).
- `POST /test/reset` clears jobs, the ledger, nonces and queued faults.

## Develop

`npm run --workspace tools/fake-snap4id-page test` / `typecheck`. Message type names come from
`@snap4id-sdk/embed-protocol`; never write them as string literals.
