---
title: Your unlock endpoint
description: When you unlock the photos of your website - check the user, keep photo credits safe, and unlock with a signed call.
documents: [web-embed, partner-api]
sidebar:
  label: Your unlock endpoint
---

For websites where [**you unlock**](/integrate/web/payments/#you-unlock) the photo. The script asks this endpoint of
yours, and your server unlocks the photo with a signed call to Snap4ID.

If the user pays Snap4ID, you need only one part of this page: [save whose photo it is](#save-whose-photo-it-is).

You need a key pair and the Partner API client: [your backend](/backend/#your-keys).

## What the script sends

```http
POST /api/photo/unlock
Content-Type: application/json
X-Snap4ID-Embed: 1

{"jobId": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42", "paymentRef": "3b241101-e2bb-4255-8caf-4136c566a962"}
```

It sends your cookies, and the headers your `unlockHeaders` returns. It does not follow redirects.

## Six steps

1. **Who is this?** Check the user's session.
2. **Is it from your page?** Require the `X-Snap4ID-Embed` header and an `Origin` equal to your own site
   ([why](/integrate/web/security/#protect-your-endpoint-from-other-sites)).
3. **Is it their photo?** The `jobId` must be one you
   [saved for this user](#save-whose-photo-it-is). If not, answer `404` and stop. Otherwise one user's credit could pay
   for someone else's photo.
4. **May they have a photo?** Find an unused **photo credit**: one paid or approved photo in your database. One credit
   unlocks one photo.
   The credit's id goes to Snap4ID as `transaction_id`: letters, digits and `. _ : -`, up to 128 characters, with no
   personal data. Snap4ID answers `400 invalid_request` to anything else (`@snap4id-sdk/partner-api` already refuses it
   with `invalid_argument`, before sending).
5. **Reserve** the credit for this `jobId`, in one database transaction, **before** you call Snap4ID. It stays reserved
   until you get a clear answer.
6. **Unlock**, then answer the browser.

Steps 5 and 6 are easy to get wrong: two tabs, a crash or a lost answer can spend a credit twice or lose it. So don't
write them yourself. Copy
[`web-unlock.ts`](https://github.com/lradomski10m/snap4id-sdk/blob/main/packages/typescript/partner-api/examples/web-unlock.ts),
one file with no framework. It calls a credit a `grant`, and its comments explain every case.

```ts
import { createPartnerClient } from '@snap4id-sdk/partner-api';
import { checkBrowserRequest, unlockWithGrant, type GrantStore } from './web-unlock';

const snap4id = createPartnerClient({
  baseUrl: 'https://snap4.id',
  partnerId: 'your-partner-id',
  keyId: process.env.SNAP4ID_KEY_ID!,
  privateKey: process.env.SNAP4ID_PRIVATE_KEY!, // PKCS#8 PEM
});

declare const grants: GrantStore; // your database: one `transaction` method
declare function jobOwner(jobId: string): Promise<string | undefined>; // your database: who the job was saved for

export async function handleUnlock(
  headers: Record<string, string | string[] | undefined>,
  userId: string | undefined, // from your session
  { jobId, paymentRef }: { jobId: string; paymentRef: string },
) {
  if (!userId) return { status: 401, body: {} };
  if (!checkBrowserRequest(headers, { portalOrigin: 'https://portal.example.com' })) return { status: 403, body: {} };
  if ((await jobOwner(jobId)) !== userId) return { status: 404, body: {} };
  return unlockWithGrant(
    { client: snap4id, grants, environment: 'production', log: console.warn },
    { userId, jobId, paymentRef },
  );
}
```

Send the returned `status` and `body` (as JSON). Use `environment: 'sandbox'` for tests that must not be billed; on
`https://snap4.id` Snap4ID has to allow it for you first.

## Save whose photo it is

When Snap4ID creates the job, send its id to your server, with the same session:

```js
function saveJob({ jobId }) {
  return fetch('/api/photo/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Snap4ID-Embed': '1' },
    body: JSON.stringify({ jobId }),
  });
}

// HTML setup: the script fires an event on the element. With `open`, `mount` or React: `onJobCreated: saveJob`.
document.addEventListener('snap4id:job-created', (event) => saveJob(event.detail));
```

The endpoint checks the session, the header and `Origin` like the unlock endpoint. The id comes from the browser, so
accept it only if `getJob` returns the job and no other user has it:

```ts
import { isPartnerApiError, type PartnerClient } from '@snap4id-sdk/partner-api';
import { checkBrowserRequest } from './web-unlock';

declare const snap4id: PartnerClient;
/** Your database: saves the job for this user if nobody has it, and says whether it is theirs now. */
declare function claimJob(jobId: string, userId: string): Promise<boolean>;

export async function handleSaveJob(
  headers: Record<string, string | string[] | undefined>,
  userId: string | undefined, // from your session
  { jobId }: { jobId: string },
) {
  if (!userId) return { status: 401 };
  if (!checkBrowserRequest(headers, { portalOrigin: 'https://portal.example.com' })) return { status: 403 };
  try {
    await snap4id.getJob(jobId);
  } catch (error) {
    return { status: isPartnerApiError(error) && error.code === 'not_found' ? 404 : 503 };
  }
  return { status: (await claimJob(jobId, userId)) ? 200 : 404 };
}
```

The save can fail, or still be on its way when the unlock request arrives. **The unlock then answers `404` all the
same**: never skip the check. No credit is used, the user sees "try again", and the next attempt works once the id is
saved. So repeat a save that got no answer or a `5xx`, and send it again from `onCompleted`.

## Answers

The status and the body must both match.

| Your endpoint answers | The user sees | The script |
| --- | --- | --- |
| `200` `{"status":"unlocked"}` | the photos, once the job is paid | done |
| `202` `{"status":"pending"}` | waiting for approval; may leave | done |
| `403` `{"status":"denied"}` | not included in your package | does not retry |
| `429`, `5xx`, no answer in 20 s | try again | retries twice, after 1 s and 3 s |
| anything else, also `401` and `404` | try again | does not retry |

The script waits 20 s, so give the whole request less: the example uses 12 s.

## Safe to repeat

The script retries, the user presses again, or closes the window and opens it while the first request still runs. So
two calls for one job can overlap. Repeating an unlock with the same credit and job is safe at Snap4ID; your endpoint
must be safe too. The example is.

## Snap4ID's answers to watch

| Code | Meaning | What to do |
| --- | --- | --- |
| `transaction_already_used` | this credit unlocked another job | it can happen for a moment right after a credit was freed: wait 1 s and try once more (the example does) |
| `already_paid` | the job is already paid some other way | the credit is **free** again, nothing to refund; answer `unlocked` |

All codes: [error codes](/reference/errors/#partner-api).

## Approval later

If someone has to approve first, run steps 1 to 3, then store the `jobId` and `paymentRef` with the user and answer
`202 {"status":"pending"}`. After the approval, call `unlockWithGrant` yourself with the stored values. A window that
is still open shows the photos.

## Get the photo

The user can download it in the page. To have it on your server too, [copy the files](/backend/#copy-the-files) right
after a successful unlock.

:::tip[Next step]
[Security settings](/integrate/web/security/).
:::
