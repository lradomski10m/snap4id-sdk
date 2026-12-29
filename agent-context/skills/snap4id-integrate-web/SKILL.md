---
name: snap4id-integrate-web
description: Add Snap4ID ID photos to a website - the script tag or @snap4id-sdk/web-embed (React too), the unlock endpoint with @snap4id-sdk/partner-api, security headers and delivery. Use when asked to add Snap4ID to a web page, portal or web app.
---

# Add Snap4ID to a website

1. Ask for (or find in config): the partner id, the site's exact addresses (Snap4ID must list them; only listed sites
   can show the page), and who pays (`/integrate/web/payments/`): the partner unlocks (`partner`) or the user pays
   Snap4ID (`snap4id`). No partner
   id yet: see `/go-live/onboarding/`, and try the demo first (skill `snap4id-try-example`).
2. Front end, the smallest form:
   `<script src="https://snap4.id/web-embed/v1.js" async></script>` and
   `<div data-snap4id="{partnerId}" data-unlock-url="/api/photo/unlock"></div>` (no `data-unlock-url` when the user
   pays Snap4ID). Need a CSRF header or events: `Snap4ID.open(options)` / `mount(element, options)` from a click
   handler. Bundled apps: `npm install @snap4id-sdk/web-embed`; React: `<Snap4ID>` from
   `@snap4id-sdk/web-embed/react`. Options: `/integrate/web/reference/`.
   In the site's own dialog instead of ours: `mount` in it, copying the code of `/integrate/web/ways-to-show/` (keep the
   job id from `onJobCreated`, `destroy()` when the dialog closes, a visible close button).
3. Unlock endpoint (`partner` only), `/integrate/web/your-backend/`:
   - copy `examples/web-unlock.ts` of `@snap4id-sdk/partner-api` from the SDK repository and implement its
     `GrantStore` on the project's database (one transaction per user);
   - route: session, then `checkBrowserRequest`, then **is this job saved for this user** (else `404`, also when the
     save has not arrived yet), then `unlockWithGrant`; send its status and JSON body;
   - save-job route (same session and origin checks), fed by `onJobCreated` / `snap4id:job-created`: accept the id only
     if `getJob` returns it and no other user has it;
   - approval needed: store `jobId` + `paymentRef`, answer `202 {"status":"pending"}`, call `unlockWithGrant` later;
   - private key (Ed25519, PKCS#8) from the server's secrets; `baseUrl: 'https://snap4.id'`.
4. If the site sends `Content-Security-Policy` or `Permissions-Policy`, add the lines from `/integrate/web/security/`.
5. Delivery (`/backend/`): copy files with `getJob` (links last 30 days); webhook `job.paid`
   (`/set-up-payments/webhooks/`) with `verifyWebhook` on the raw body, deduplicated on `event_id` (`payment` is `partner` or `snap4id`).
6. Several people on one page: call `destroy()` between them, or pass each one's `jobId`.
7. Tests: unlock success, the same request twice at once, no credit (`403`), another site's `Origin` refused, a lost
   answer then a repeat, webhook with a tampered signature. Against the fake Snap4ID page, then the launch checklist:
   `/integrate/web/launch/`.

Never treat `onCompleted` as payment, never put the private key in the browser, never invent a Snap4ID origin.
