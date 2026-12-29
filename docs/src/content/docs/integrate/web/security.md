---
title: Security of your website
description: Allowed sites, Content Security Policy and Permissions-Policy lines, protecting your unlock endpoint, and pinning the script.
documents: [web-embed]
sidebar:
  label: Security
---

## Allowed sites

Only the sites on your list can show the Snap4ID page. Your partner id is visible in your page's source, but another
site using it gets nothing: the browser refuses to frame the page, and the page checks the parent before it shows
anything.

- **Adding a site is done by Snap4ID.** Tell us ahead of time.
- Give exact addresses, such as `https://portal.example.com`. No wildcards: `www.example.com` and `example.com` are
  two sites.
- A removed site stops working within about 6 minutes. A window that is already open keeps working until it is closed.
- If another site frames your page, it must be on the list too.

## The browser never decides

A photo is free only after your server's signed unlock, or a payment to Snap4ID. `onCompleted`, the events and
anything else in the browser are for the screen. Don't record a payment or hand out anything because of them.

## Your security headers

No `Content-Security-Policy` yet? Consider sending `frame-src https://snap4.id` as extra protection: the browser then
refuses any other frame on your pages, so list your other frames too.

If your site already sends these headers, **add** these to your lines. In `Content-Security-Policy`:

```text
script-src https://snap4.id
frame-src https://snap4.id
```

In `Permissions-Policy`:

```text
camera=(self "https://snap4.id"), payment=(self "https://snap4.id" "https://js.stripe.com")
```

- `payment` is needed only when the user pays Snap4ID.
- If your unlock URL is on another origin, add it to `connect-src`.
- The script needs no `'unsafe-inline'`.
- With the npm package the script is part of your code, so `script-src https://snap4.id` is not needed.
- Cross-origin isolation (COOP / COEP) is not supported.

To stop other sites from framing your own pages, also send `Content-Security-Policy: frame-ancestors 'self'`.

## Protect your endpoint from other sites

Another website could make your logged-in user's browser call your unlock endpoint and spend their credit. So:

- unlock only a `jobId` you [saved for that user](/integrate/web/your-backend/#save-whose-photo-it-is), or one user's
  credit can pay for someone else's photo;
- require the header `X-Snap4ID-Embed`, **and** an `Origin` equal to your own site;
- use your framework's CSRF token too, if it has one: send it with `unlockHeaders`;
- don't rely on `SameSite` cookies alone.

If the endpoint is on another origin than the page, it needs `https` and CORS: allow your page's origin with
credentials, and the headers `Content-Type`, `X-Snap4ID-Embed` and your own.

## Pinning the script

`https://snap4.id/web-embed/v1.js` gets fixes without any change on your side, so it has no integrity hash. To decide
yourself when the code changes, install `@snap4id-sdk/web-embed` from npm and pin the version.

The script stores nothing in the browser.

:::tip[Next step]
[Test and launch](/integrate/web/launch/).
:::
