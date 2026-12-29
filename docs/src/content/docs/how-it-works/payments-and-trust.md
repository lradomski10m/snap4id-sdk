---
title: Payment and unlocking
description: A server always unlocks the photo, never the app or the browser - who takes the payment in a mobile app and on a website, and what Snap4ID checks on every unlock.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api, web-embed]
sidebar:
  label: Payment and unlocking
---

Until a photo is paid or approved, the user sees only a preview. **Unlocking** it marks the job as paid and releases
the files.

**A server always unlocks the photo, never the app or the browser.** Anyone can change what runs on their own phone
or computer, so "it's paid" from there proves nothing.

An unlock is a request to Snap4ID signed with a private key. Who sends it depends on your setup, but Snap4ID checks
the same things each time:

- the signature belongs to you, and so does the job;
- the payment reference was made for this job, on this platform (iOS, Android or website);
- the same payment never unlocked another photo (else `transaction_already_used`);
- the job is not already paid by another payment (else `already_paid`).

Repeating an unlock is safe: the same payment for the same job gets the same answer.

## In an app

The user pays **you**, through the App Store or Google Play. You are the seller (merchant of record). The store signs a
receipt, a server checks it, and then unlocks the photo:

| | Snap4ID checks | Our verifier server | Your own backend |
| --- | --- | --- | --- |
| **Who checks the receipt** | Snap4ID | a ready-made server that you run | your code |
| **You build** | nothing | configuration only | an endpoint |
| **The seller** | you | you | you |

Which one to take: [choose your app setup](/choose-your-setup/). How it works in detail:
[store purchases](/set-up-payments/store-purchases/).

## On a website

There are two ways. Snap4ID sets one for your account; the browser can't change it.

| | You unlock | The user pays Snap4ID |
| --- | --- | --- |
| **Good for** | photos that are part of what you sell, for example a course | selling photos without handling payments |
| **What decides** | your server, by your own rule | a card, Apple Pay, Google Pay or BLIK payment in the page |
| **The seller** | you | Snap4ID; your share follows your partner agreement |
| **Price in the page** | none | Snap4ID's list price |
| **You build** | [one endpoint](/integrate/web/your-backend/) | nothing on your server, unless you want the files there |

More about both: [website payments](/integrate/web/payments/).

:::tip[Next step]
[Receiving the files](/how-it-works/receiving-files/): what you and the user get, and how long it lasts.
:::
