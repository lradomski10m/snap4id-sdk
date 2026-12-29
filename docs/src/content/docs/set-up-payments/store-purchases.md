---
title: Store purchases in your app
description: How an App Store or Google Play purchase unlocks a photo - every message in order, the payment reference, the receipt check, finishing after the unlock, prices, duplicates and what happens when the app is killed.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api]
sidebar:
  label: How it works
---

The user buys the photo from **you**, as a consumable in-app purchase. A server checks the store's receipt and unlocks
the photo. With our React Native component and its built-in store you write none of the steps below; still, read
[finish after the unlock](#finish-after-the-unlock) and [duplicates](#duplicates-and-refunds).

## Every message in order

```mermaid
sequenceDiagram
  autonumber
  participant P as Snap4ID page
  participant H as Your app (host)
  participant S as Store
  participant R as Purchase check
  participant SV as Snap4ID

  H->>P: open https://snap4.id/embed/{partnerId} (shim injected first)
  P->>H: hello (trustMode, productIds)
  H-->>P: hello reply (platform, consent)
  H-->>P: price.result (store price of the product)
  P->>SV: upload + process photo
  P->>H: job.created
  P->>H: purchase.request (productId, paymentRef)
  H->>S: buy, bound to paymentRef
  S-->>H: purchase + receipt (left unfinished)
  H->>R: receipt (via the page, or to your backend)
  R->>SV: verify and unlock the job
  H-->>P: purchase.result
  SV-->>P: job paid, links signed
  P->>H: job.completed (orderCode, files)
  H->>S: finish the purchase
  H->>H: copy the files
  P->>H: close
```

In your own native host, the [host contract](/integrate/native-app/) says what to do at each step.

## The purchase belongs to one photo

Every `purchase.request` carries a new `paymentRef` (UUID v4). Your app passes it into the store purchase: App Store
`appAccountToken`, or Google Play `obfuscatedProfileId` (both equal `storeBinding` in the request). The store signs it
into the receipt, so the receipt proves which photo it paid for. A receipt without the right reference is refused
(`binding_mismatch`).

## The receipt check

Whoever checks, a **server** does the same two steps:

1. **Validate the receipt**, offline, against your store details. App Store: the StoreKit JWS chains to Apple's
   root certificate, and names your bundle id, one of your products, `appAccountToken` = the payment ref, and is not
   revoked. Google Play: `originalJson` verifies with your Play licensing public key, and names your package, one of
   your products, `obfuscatedProfileId` = the payment ref, a completed purchase. In both, the store environment must
   be one you accept.
2. **Ask Snap4ID to unlock the job**: `POST /api/v1/partner/jobs/{jobId}/unlock`, naming the payment ref, product,
   transaction id and environment (plus the price; the receipt is attached for audit only), signed with an Ed25519
   key registered for your partner id. Snap4ID does not check the receipt again: the signature is what it trusts.
   Besides the [checks of every unlock](/how-it-works/payments-and-trust/), the product must be one of yours, and the
   environment must be allowed and match the platform.

Who does it, in detail (to choose, see [choose your app setup](/choose-your-setup/#2-who-checks-the-purchase)):

| | Snap4ID checks | You check: our verifier server | You check: your own backend |
| --- | --- | --- | --- |
| Receives the receipt | Snap4ID's verifier, from the page | your verifier server, from the page | your backend, from your app |
| Validates it with | the store details you sent Snap4ID | the store details in your server's configuration | your code; our [verifier library](/reference/purchase-verifier/) does the checks |
| Signs the unlock with | a key Snap4ID holds for your partner id | your Ed25519 key, on your server | your Ed25519 key, in your secret manager |
| Snap4ID configures | your store details and product ids | your product ids, your public key, your server's URL | your product ids, your public key |
| Set up | [Snap4ID checks purchases](/set-up-payments/snap4id-checks/) | [our verifier server](/set-up-payments/our-verifier-server/) | [your own backend](/set-up-payments/your-backend/) |

Your app must match what Snap4ID has in your configuration. The page reports it in `hello`; the React Native component
compares it with your app (`onVerifyPurchase` present ⇒ your own backend) and fails with `trust_mode_mismatch` if they
differ.

## Finish after the unlock

If a purchase is finished before the photo is unlocked and the app is killed in between, the store no longer returns
the purchase, and nobody can prove the payment. So the purchase stays **unfinished** until the unlock is known:

- Snap4ID or your verifier server checks: when `job.completed` arrives for the job;
- your own backend checks: when your backend answered that it unlocked the job.

Then finish (acknowledge / consume) it, once. Libraries that finish purchases on their own (RevenueCat by default)
break this: use observer mode, or the component's built-in store.

## Prices

The order button shows the store's localized price. The product is your in-app purchase item; Snap4ID has its id for
each store from your onboarding. So the page names the product, and your app only looks up its price (`price.result`).

On iOS the check reads the charged price from the signed transaction. Google Play receipts carry no price, so the app
reports the store price it knows (`purchase.result.price`).

## Duplicates and refunds

A second purchase can arrive for a photo that is already paid, for example an "Ask to Buy" approved after the user
bought again. The unlock then answers `already_paid`. The extra purchase is reported as `duplicate_purchase` (with
`paymentRef`, plus `jobId` / `transactionId` when your app bought it) and finished, so the store stops returning it.
**Refund it**, once per transaction: a kill can repeat the report, but never lose it.

A transaction that already unlocked another photo is refused (`transaction_already_used`).

## If the app is killed

| Killed while… | On the next start |
| --- | --- |
| the store sheet was open | an approved purchase is found among the store's unfinished purchases and unlocked; a pending one stays pending (up to 24 h) |
| after paying, before the unlock | the purchase is still unfinished: it is unlocked again, which is safe to repeat |
| after the unlock, before the files arrived | the job is opened again in the background and delivered |
| while storing the files | the delivery runs again for the same job |

So `onCompleted` / `job.completed` can come more than once for a job: store the files by `jobId`. The component calls
`onCompleted` until it succeeds, and once more if the app dies right after that.

## Store environments

Production accepts `production` receipts only. App Review buys with sandbox receipts against production, so Snap4ID can
accept `sandbox` until a date you agree; it then ends by itself. Receipts of an Xcode StoreKit configuration and of the
SDK's fake store are never accepted in production. See [testing](/test/app-store/).

:::tip[Next step]
Set up the check: [Snap4ID checks purchases](/set-up-payments/snap4id-checks/),
[our verifier server](/set-up-payments/our-verifier-server/) or [your own backend](/set-up-payments/your-backend/).
:::
