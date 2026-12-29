---
title: Get your partner id
description: What you send Snap4ID to go live, and what you get back.
documents: [app-embed, partner-api, web-embed]
sidebar:
  label: Get your partner id
prev: false
---

Your app or website runs against `https://snap4.id` with a **partner id** from Snap4ID. To get one, write to
**service@snap4.id**. Onboarding starts with the partner agreement.

## What you send

For both:

- The documents and locales you need.
- Your colours, if you want [your own look](/customize/theme/).
- Optional: a webhook URL for [`job.paid`](/set-up-payments/webhooks/).

For a **mobile app**:

- Your iOS bundle id and / or Android package name.
- Your product ids: one **consumable** in-app product per price, in each store.
- [Who checks purchases](/choose-your-setup/). Snap4ID checks: also your Play licensing public key and the accepted
  environments ([details](/set-up-payments/snap4id-checks/#what-you-send-us)). You check: your Ed25519 **public** key
  ([our verifier server](/set-up-payments/our-verifier-server/), [your own backend](/set-up-payments/your-backend/)).

For a **website**:

- The exact address of every site that will show Snap4ID, for example `https://portal.example.com`
  ([allowed sites](/integrate/web/security/#allowed-sites)).
- [Who pays](/integrate/web/payments/): you unlock, or the user pays Snap4ID.
- Your Ed25519 **public** key ([how](/backend/#your-keys)): needed when you unlock, and to get the files on your
  server.

Send only public identifiers: never a private key, a store secret or a service-account file.

## What you get back

- Your **partner id**: `partnerId` in an app, `data-snap4id` on a website.
- Your settings at Snap4ID: locale, document, default theme, done screen; who checks purchases (app); the allowed
  sites and who pays (website).
- A **key id** for your public key, if you sent one.
- On request, for tests: a sandbox window for the stores until a date you agree (app), or unbilled `sandbox`
  unlocks (website).

:::tip[Next step]
Test and launch: [mobile app](/go-live/checklist/), [website](/integrate/web/launch/).
:::
