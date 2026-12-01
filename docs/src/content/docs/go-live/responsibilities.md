---
title: Who does what after launch
description: What Snap4ID runs and answers for, and what stays with you as the merchant of record - refunds, support, terms and keys.
documents: [app-embed, partner-api]
sidebar:
  label: Who does what
  order: 2
---

| Area | Snap4ID | You |
| --- | --- | --- |
| **Page and processing** | runs the page, processes photos, keeps jobs and files for 30 days | keep the SDK current; copy the files you keep |
| **Purchase check** | when Snap4ID checks: checks receipts with your store details, holds its signing key | when you check (our verifier server or your own backend): checks receipts, holds your Ed25519 key, calls the Partner API |
| **Store details** | applies changes you send (new or retired products, a new app, the Play key) | tell Snap4ID before you ship a new product id; keep retired ids listed 30 days |
| **Payments** | never charges your users; releases files on the unlock | merchant of record: the store pays you |
| **Refunds** | | yours. App Store: the user asks Apple; Google Play: Play Console or the Play Developer API. Always refund `duplicate_purchase` |
| **User support** | second line: answers you with the order code | first line to your users |
| **Terms and privacy** | processes photos as your processor | your terms cover Snap4ID and the purchase; your privacy policy names Snap4ID |
| **Sandbox windows** | opens and closes them on request | ask before App Review and testing against production |
| **Webhooks** | delivers `job.paid` at least once for 72 hours | verify, dedupe, answer fast; ask to disable it when you offboard |
| **Keys** | revokes a key on request | rotate: register the new key, switch, ask Snap4ID to revoke the old one |

## Contacting support

Send the **order code** (6 characters, on the done screen and in `job.completed`), the job id, the `paymentRef` and,
for Partner API calls, the `requestId` of the error. Never send receipts, keys or full signed links.

:::tip[Next step]
Keep the [troubleshooting guide](/help/troubleshooting/) and the [FAQ](/help/faq/) at hand.
:::
