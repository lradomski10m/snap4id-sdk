---
title: FAQ
description: Short answers to the questions partners ask most.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api]
sidebar:
  order: 2
---

## Do I need React Native?

No. The React Native component is one way to host the page; any native app (iOS, Android, Flutter) can implement the
[bridge protocol](/reference/bridge-protocol/) directly: see [any native app](/integrate/native-app/).

## Do I need a backend?

No. When [Snap4ID checks purchases](/set-up-payments/snap4id-checks/) you send Snap4ID your store details once
and run no server. A backend is needed only if you choose to check receipts yourself.

## Can my app verify the receipt itself?

No. Receipts are checked on a server (Snap4ID's or yours), never in the app: an app can be modified, so a check
there would prove nothing.

## Who is the seller?

You are the merchant of record: the user buys in your app, the store pays you, and refunds are yours.

## Why must the purchase stay unfinished until the unlock?

If the app is killed between finishing the purchase and the unlock, the store no longer returns the purchase and the
payment can't be proven. Unfinished, it is found again on the next start and unlocked.

## Can I use RevenueCat?

Yes, in **observer mode** (it must not finish transactions on its own), with
[your own store code](/integrate/react-native/own-store/).

## What does the user see after paying?

Your choice of [done screen](/customize/done-screen/): all files, the photo only, or nothing (your own UI shows the
files). Your app always receives every file.

## How long are the files available?

30 days. Copy them; the links expire with the job.

## Can I change the look and wording?

Yes, within limits: [theme tokens](/customize/theme/) and a short list of [texts](/customize/texts/).

## Does the page show cookie banners or its own terms?

No. Analytics follow the consent your app passes; your terms cover Snap4ID. See
[privacy and consent](/how-it-works/privacy-and-consent/).

## How do I test without paying?

The [fake store](/test/fake-store/) with the SDK's [fake Snap4ID page](/test/fake-store/#the-fake-snap4id-page), StoreKit configuration files in
[Xcode](/test/app-store/), and [Play license testers](/test/google-play/).
