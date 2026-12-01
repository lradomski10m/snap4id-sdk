---
title: Get your partner id
description: What you send Snap4ID to go live, and what you get back.
documents: [app-embed, partner-api]
sidebar:
  label: Get your partner id
  order: 0
---

Your app runs against `https://snap4.id` with a **partner id** from Snap4ID. To get one, write to
**service@snap4.id**. Onboarding starts with the partner agreement.

## What you send

- The documents and locales you need.
- Your iOS bundle id and / or Android package name.
- Your product ids: one **consumable** in-app product per price, in each store.
- [Who checks purchases](/choose-your-setup/). Snap4ID checks: also your Play licensing public key and the accepted
  environments ([details](/set-up-payments/snap4id-checks/#what-you-send-us)). You check: your Ed25519 **public** key
  ([our verifier server](/set-up-payments/our-verifier-server/), [your own backend](/set-up-payments/your-backend/)).
- Optional: a webhook URL for `job.paid`.

Send only public identifiers: never a private key, a store secret or a service-account file.

## What you get back

- Your **partner id**: the client's `partnerId`, part of the page URL `https://snap4.id/embed/{partnerId}`.
- Your partner configuration: locale, document, default theme, done screen, who checks purchases.
- You check: a **key id** for your public key.
- On request: a sandbox window for store testing, until a date you agree.

:::tip[Next step]
The [launch checklist](/go-live/checklist/).
:::
