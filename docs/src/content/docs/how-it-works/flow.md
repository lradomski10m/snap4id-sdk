---
title: The flow
description: From opening the Snap4ID page to the finished files - what is the same everywhere, then step by step in a mobile app and on a website.
documents: [embed-protocol, app-embed, web-embed]
---

Every photo goes through the same four steps:

1. **Open.** Your app or website opens the Snap4ID page. The two connect and stay in touch while the page is open.
2. **Photo.** The user takes or picks a photo. Snap4ID creates a **job** for it, tells you the job's id, processes the
   photo and shows a preview.
3. **Payment or unlock.** The user presses the order button. The photo is paid or approved, and a server unlocks it.
4. **Files.** The page shows the files and tells you that the photo is ready.

The user can stop at any point and [come back](/how-it-works/delivery-and-recovery/).

## In an app

Your app opens the page in a WebView, full screen. The [React Native component](/integrate/react-native/) does every
step for you; [any other native app](/integrate/native-app/) does them itself.

```mermaid
sequenceDiagram
  autonumber
  participant P as Snap4ID page
  participant H as Your app
  participant S as Store
  participant R as Purchase check (server)
  participant SV as Snap4ID

  H->>P: open the page in a WebView
  P->>H: photo started (job id)
  P->>H: the user pressed the order button
  H->>S: buy the photo
  S-->>H: purchase and its receipt
  H->>R: receipt (through the page, or from your app)
  R->>SV: receipt is good: signed unlock
  SV-->>P: job paid, files ready
  P->>H: photo ready, with the files
  H->>S: finish the purchase
```

The purchase check is run by Snap4ID, or by you. Every message, and the rules that keep a paid photo safe:
[store purchases](/set-up-payments/store-purchases/).

## On a website

Our [script](/integrate/web/) opens the page in an iframe and talks to it. You write no messages yourself.

When **you unlock** the photo:

```mermaid
sequenceDiagram
  autonumber
  participant P as Snap4ID page
  participant H as Your web page (script)
  participant B as Your server
  participant SV as Snap4ID

  H->>P: open the page in an iframe
  P->>H: photo started (job id)
  H->>B: save whose photo it is
  P->>H: the user pressed the order button
  H->>B: unlock request, with the user's session
  B->>SV: signed unlock
  B-->>H: unlocked, pending or denied
  SV-->>P: job paid, files ready
  P->>H: photo ready
```

When **the user pays Snap4ID**, the payment happens inside the page. Steps 4 to 7 fall away: there is nothing to
unlock.

What to build for each: [website payments](/integrate/web/payments/).

:::tip[Next step]
[Payment and unlocking](/how-it-works/payments-and-trust/): who pays whom, and why a server always decides.
:::
