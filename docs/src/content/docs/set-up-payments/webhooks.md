---
title: Receive the job.paid webhook
description: Get the signed job.paid event on your backend, verify it on the raw body and dedupe it.
documents: [partner-api]
sidebar:
  label: Webhooks
---

When a photo of yours is paid, in your app or on your website, Snap4ID can `POST` a signed `job.paid` event to your
webhook URL. It is optional. Use it to record payments on your server and to [copy the files](/backend/#copy-the-files).
Give Snap4ID the URL when you [get your partner id](/go-live/onboarding/).

```json
{
  "event_id": "3b494732-257b-5290-bd93-33a64be78a6f",
  "type": "job.paid",
  "job_id": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42",
  "order_code": "7K3M9Q",
  "paid_at": "2026-11-24T12:00:00.000Z",
  "payment": "partner",
  "payment_ref": "3b241101-e2bb-4255-8caf-4136c566a962"
}
```

- `payment` says who took the payment: `partner` (you, in an app or on a website) or `snap4id` (the user paid Snap4ID on
  your website). With `snap4id`, `payment_ref` is `null`.
- It carries no files and does not name your user: look up `job_id`, which you
  [saved for them](/backend/#copy-the-files).

## Receive it

`snap4id` is your [Partner API client](/backend/#the-client).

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
    res.status(200).json({ duplicate: true });
    return;
  }
  await markPaid(result.event.job_id, result.event.payment);
  await rememberProcessed(result.event.event_id);
  res.status(200).end();
  // then, e.g., snap4id.getJob(jobId) and copy the files
});
```

Without a client: `createWebhookVerifier({ keysUrl: 'https://snap4.id/api/v1/partner/webhook-keys' })`.

## Rules

| Result | Answer | Why |
| --- | --- | --- |
| verified, new `event_id` | process, then `2xx` | delivered |
| verified, `event_id` already processed | `2xx`, do nothing | retries carry the same body and `event_id` |
| `keys_unavailable` | `503` | Snap4ID retries |
| any other failure | `401` (or `400`), **never `410`** | `410` drops a genuine event for good |
| you deliberately stop this event | `410` | the only way to stop retries |

- Delivery is **at least once**, retried with backoff for **72 hours** after `paid_at`, each attempt with a fresh
  timestamp and signature but the same body. The 5-minute signature window is not a replay guard; `event_id`
  dedupe is (it is the UUID v5 of the job id).
- Verification order: headers present, key id known, `|now − x-timestamp| ≤ 5 min`, Ed25519 signature over
  `key_id\ntimestamp\nsha256(raw body)`, then a valid event. Keys are cached for an hour; an unknown key id refetches
  once (rotation), at most once a minute.
- Never act on the body of a failed verification. A failing webhook never affects the photo: the user
  still gets it.
- To stop deliveries when you offboard, ask Snap4ID to disable your webhook.

Wire contract: [Partner API](/reference/partner-api/).

## Test it

- **Signed fixtures.** `@snap4id-sdk/embed-protocol/node` has webhook signing helpers and test keys. Sign a body and
  check that your receiver accepts it, refuses a changed body with `401`, and answers a repeated `event_id` with `2xx`
  and no side effect.
- **From the fake page.** Start the [fake Snap4ID page](/try-it/#start-the-fake-snap4id-page) with your address, and
  finish a photo:

  ```sh
  FAKE_SNAP4ID_WEBHOOK_URL=http://127.0.0.1:3000/webhooks/snap4id npm run fake-page
  ```

  Your receiver then reads the keys from the fake page: use its address as the client's `baseUrl`. App partners: only
  `test-backend` sends webhooks.
- **Your own code instead of ours.** The SDK repository's `contracts/` has test vectors for the signature.

:::tip[Next step]
[Get your partner id](/go-live/onboarding/), or launch: [mobile app](/go-live/checklist/),
[website](/integrate/web/launch/).
:::
