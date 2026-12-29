---
title: Mobile app or website
description: What is the same in both forms of Snap4ID embedding and what differs - how the page is shown, who takes the payment and what you build.
documents: [app-embed, web-embed]
---

The photo part is the same everywhere: the same Snap4ID page takes and processes the photo. What differs is around it.

| | Mobile app | Website |
| --- | --- | --- |
| **How the page is shown** | in a WebView, full screen | in an iframe: in our window, inside your page, or in your own window |
| **Who takes the payment** | the user pays you, through the App Store or Google Play | you unlock the photo by your own rule, or the user pays Snap4ID in the page |
| **Who unlocks the photo** | Snap4ID, after checking the store purchase; or a server of yours | your server; or Snap4ID, after the user paid it |
| **What you build** | one screen with our React Native component, or the host code in a native app; one product in each store | one script and one `<div>`; one endpoint if you unlock |
| **Do you need a server?** | only if you check the purchases, or want the files there | only if you unlock, or want the files there |
| **Where the files go** | into your app | the user downloads them in the page |
| **Whose terms** | yours | yours; Snap4ID's when the user pays Snap4ID |

## The same in both

- One partner id, and one place where Snap4ID keeps your settings. You can have both an app and a website.
- Your [colours and texts](/customize/theme/) in the page.
- Photos and files live at Snap4ID for **30 days**.
- Your server can [read a photo and copy its files](/backend/), and get a [webhook](/set-up-payments/webhooks/) when one
  is paid.

## Which one is yours?

- **People install you from a store:** a mobile app.
- **People use you in a browser**, on a computer or a phone: a website. The camera works in both.

:::tip[Next step]
[Try it now](/try-it/), without an account. Or start: [mobile app](/choose-your-setup/), [website](/integrate/web/).
:::
