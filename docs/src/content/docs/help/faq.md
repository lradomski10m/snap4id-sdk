---
title: FAQ
description: Short answers to the questions partners ask most - for everyone, for mobile apps and for websites.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api, web-embed]
---

## For everyone

### Mobile app or website?

Both work, also with one partner id: [what differs](/overview/app-or-website/).

### How do I test without paying?

With the fake Snap4ID page on your computer: [try it now](/try-it/). For your own app: the
[fake store](/test/fake-store/), then [Xcode](/test/app-store/) and [Play license testers](/test/google-play/). For your
own website: [test and launch](/integrate/web/launch/).

### How long are the files available?

30 days. [Copy them](/backend/#copy-the-files); the links stop working with the job.

### Can I change the look and the wording?

Yes, within limits: [colours and font](/customize/theme/), and a short list of [texts](/customize/texts/).

### What does the user see at the end?

Your choice of [done screen](/customize/done-screen/): all files, the photo only, or nothing.

### Does the page show a cookie banner?

No. Analytics follow the consent you pass: [privacy and consent](/how-it-works/privacy-and-consent/).

## Mobile apps

### Do I need React Native?

No. Any native app (iOS, Android, Flutter) can show the page through the
[bridge protocol](/reference/bridge-protocol/): see [any native app](/integrate/native-app/).

### Do I need a server?

No. When [Snap4ID checks purchases](/set-up-payments/snap4id-checks/), you send Snap4ID your store details once and run
no server. You need one only if you choose to check receipts yourself.

### Can my app verify the receipt itself?

No. An app can be modified, so [a server always decides](/how-it-works/payments-and-trust/).

### Who is the seller?

You (merchant of record): the user buys in your app and accepts your terms, the store pays you, and refunds are yours.

### Why must the purchase stay unfinished until the unlock?

So that a killed app can't lose it: [finish after the unlock](/set-up-payments/store-purchases/#finish-after-the-unlock).

### Can I use RevenueCat?

Yes, in **observer mode** (it must not finish transactions on its own), with
[your own store code](/integrate/react-native/own-store/).

## Websites

### Do I need a server?

Only if [you unlock](/integrate/web/payments/#you-unlock) the photos, or want the files yourself.

### Who sells the photo, and who sends the email?

Snap4ID, when the user pays Snap4ID: it also shows its own terms. You, when you unlock the photo.

### Can someone else use my partner id on their site?

No. Only the sites on your [list](/integrate/web/security/#allowed-sites) can show the page. Snap4ID adds sites.

### Can I show it in my own popup?

Yes: [your own window](/integrate/web/ways-to-show/#your-own-window).
