---
title: Privacy and consent
description: What stays where and for how long, how analytics consent travels from your app or website, and whose terms the user accepts.
documents: [app-embed, embed-protocol, web-embed]
next: false
---

## Analytics consent comes from you

The embedded page shows no cookie banner. It runs Snap4ID analytics only when **you** say the user allowed statistics:

- pass `consent: { statistics: true }` only from the user's real choice;
- without it, or with `false`, analytics stay off;
- if the user changes their mind while the page is open, pass the new choice;
- marketing is never used in embedded pages, whatever you send.

## Photos and files

The photo, the job and the files stay at Snap4ID for **30 days**, then they are deleted. Your privacy policy should
name Snap4ID as the service that processes the photo.

Your private key stays on your server. Nothing secret is ever in an app or a web page.

## In an app

- **Consent:** `<Snap4IdFlow consent={{ statistics }}>`; in a native app, `consent` in your `hello`, and
  `consent.changed` when it changes.
- **Terms:** the page shows none of its own. The user accepts **your** terms in your app; they must cover Snap4ID
  processing the photo, and the store purchase.
- **Receipts** go only to the server that checks them: Snap4ID's, or yours.
- **Logs:** the bridge log that the component gives you (`onBridgeMessage`) has no receipts, store secrets or signed
  links in it. Still, don't store it in release builds.

## On a website

- **Consent:** the `consent` option, and `setConsent` when it changes ([options](/integrate/web/reference/#javascript)).
- **Terms:** when you unlock, the user accepts **your** terms, on your site; they must cover Snap4ID processing the
  photo. When the user pays Snap4ID, the page shows Snap4ID's terms, and Snap4ID sends the order email.
- **Browser storage:** the script stores nothing in the browser.

:::tip[Next step]
Start building: [mobile app](/choose-your-setup/) or [website](/integrate/web/).
:::
