---
title: Glossary
description: The words these docs use, in one place - shared words first, then those for mobile apps and for websites.
documents: [app-embed, embed-protocol, partner-api, purchase-verifier, web-embed]
---

## Everywhere

| Term | Meaning |
| --- | --- |
| **Page** | The Snap4ID web page at `https://snap4.id/embed/{partnerId}`, in your app or website: photo, preview, order, done screen |
| **Partner id** | Your id at Snap4ID, from onboarding; part of the page's address |
| **Job** | One photo order. Its id looks like `eu-6f1c2b9e-…`; it lives for 30 days |
| **Order code** | Six characters (for example `7K3M9Q`) shown to the user and quoted to support |
| **Unlock** | Marking a job as paid. Only a server can do it, and only then are the files released |
| **Payment ref** | A fresh UUID per order request; it ties the payment to the job |
| **Artifact** | One delivered file: the main photo, the print sheet (JPG and PDF), a transparent PNG |
| **Done screen** | The last step of the page: all files, the photo only, or none |
| **Partner API** | Signed server-to-server API: unlock a job, read a job, webhook keys |

## Mobile app

| Term | Meaning |
| --- | --- |
| **Host app** | Your app, which shows the page in a WebView |
| **Component** | `@snap4id-sdk/app-embed`, the React Native implementation of the host side |
| **Bridge** | The message channel between the page and your app: the [bridge protocol](/reference/bridge-protocol/) |
| **Shim** | A small script your app injects before the page's scripts; it defines the bridge |
| **Receipt** | The store's signed proof of a purchase: a StoreKit 2 JWS, or Play's purchase data and signature |
| **Store binding** | Where the payment ref goes in the purchase: App Store `appAccountToken`, Google Play `obfuscatedProfileId` |
| **Purchase check** | Who checks receipts and unlocks: Snap4ID, or you. The protocol calls it the [trust mode](/reference/bridge-protocol/#who-checks-the-purchase-trust-mode) |
| **Verifier** | The service that checks a receipt against your store details and unlocks the job: Snap4ID's, or our ready-made verifier server run by you |
| **Verifier library** | `@snap4id-sdk/purchase-verifier`: the same checks, for your own backend |
| **Finish / consume** | Telling the store a consumable purchase is done. Only after the unlock, or a killed app loses it |
| **Merchant of record** | The seller the store pays and the user buys from: you |

## Website

| Term | Meaning |
| --- | --- |
| **Script** | `v1.js`, or `@snap4id-sdk/web-embed` from npm: shows the page on your website |
| **Allowed sites** | The addresses that may show your Snap4ID page; Snap4ID keeps the list |
| **You unlock** | You decide who gets a photo, and your server unlocks it (`partner`) |
| **The user pays Snap4ID** | The payment happens in the page and unlocks the photo (`snap4id`) |
| **Photo credit** | One paid or approved photo in your database; one credit unlocks one photo |

:::tip[Next step]
[The flow](/how-it-works/flow/): from opening the page to the files.
:::
