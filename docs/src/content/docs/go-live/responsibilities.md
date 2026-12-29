---
title: Who does what after launch
description: What Snap4ID runs and answers for, and what stays with you - for every partner, then for mobile apps and for websites.
documents: [app-embed, partner-api, web-embed]
sidebar:
  label: Who does what
---

## For everyone

| Area | Snap4ID | You |
| --- | --- | --- |
| **Page and processing** | runs the page, processes photos, keeps jobs and files for 30 days | copy the files you keep; keep the npm packages you use current |
| **User support** | second line: answers you with the order code | first line to your users |
| **Privacy** | processes photos as your processor | your privacy policy names Snap4ID |
| **Webhooks** | delivers `job.paid` at least once for 72 hours | verify, dedupe, answer fast; ask to disable it when you offboard |
| **Keys** | revokes a key on request | keep the private key safe, and [rotate it](/backend/#your-keys) |

## In an app

| Area | Snap4ID | You |
| --- | --- | --- |
| **Purchase check** | when Snap4ID checks: checks receipts with your store details, holds its signing key | when you check (our verifier server or your own backend): check receipts, hold your Ed25519 key, call the Partner API |
| **Store details** | applies changes you send (new or retired products, a new app, the Play key) | tell Snap4ID before you ship a new product id; keep retired ids listed 30 days |
| **Payments** | never charges your users; releases files on the unlock | merchant of record: the store pays you |
| **Refunds** | | yours. App Store: the user asks Apple; Google Play: Play Console or the Play Developer API. Always refund `duplicate_purchase` |
| **Terms** | | your terms cover Snap4ID and the purchase |
| **Sandbox windows** | opens and closes them on request | ask before App Review and testing against production |

## On a website

| Area | Snap4ID | You |
| --- | --- | --- |
| **Allowed sites** | keeps the list, and adds or removes sites on request | tell Snap4ID before you use a new address |
| **You unlock** | releases the files on your signed unlock | decide who gets a photo; payments, refunds and terms are yours |
| **The user pays Snap4ID** | is the seller: takes the payment, shows its terms, sends the order email | your share follows your partner agreement |

## Contacting support

Send the **order code** (6 characters, shown at the end and sent in `onCompleted`), the job id and, for Partner API
calls, the `requestId` of the error. For an app purchase, also the `paymentRef`. Never send receipts, keys or full
signed links.

:::tip[Next step]
Keep the [troubleshooting guide](/help/troubleshooting/) and the [FAQ](/help/faq/) at hand.
:::
