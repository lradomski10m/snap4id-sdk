---
title: Choose your setup
description: Two decisions - how your app hosts the page, and who checks the store purchase - and where each combination is documented.
documents: [app-embed, embed-protocol, purchase-verifier]
sidebar:
  label: Choose your setup
---

Every integration makes two independent choices. You can change either later; the page stays the same.

## 1. How your app hosts the page

| | React Native component | Any native app |
| --- | --- | --- |
| **For** | React Native / Expo apps | Swift / UIKit / SwiftUI, Kotlin / Java, Flutter, other WebView stacks |
| **You write** | a client config and one screen | the host side of the bridge: WebView setup, message handling, store code |
| **Bridge, recovery, delivery** | done by `@snap4id-sdk/app-embed` | your code, following the [bridge protocol](/reference/bridge-protocol/) |
| **Store purchase** | built in (`expo-iap`), or [your own store code](/integrate/react-native/own-store/) | StoreKit 2 / Play Billing in your app |
| **Start** | [React Native component](/integrate/react-native/) | [Any native app](/integrate/native-app/) |

## 2. Who checks the purchase?

Before Snap4ID releases the files, someone checks the store receipt and unlocks the job. That check always runs on a
**server**, never in your app: an app can be modified, so a check there proves nothing.

### Snap4ID checks purchases, or you do?

| | Snap4ID checks purchases | You check |
| --- | --- | --- |
| **How** | the page sends the receipt to Snap4ID, which validates it and unlocks the job | a server of yours validates the receipt, then asks Snap4ID to unlock the job with a request signed with your key |
| **Snap4ID needs** | your store specifics: iOS bundle id, Android package, product ids, Play licensing public key, accepted environments. You send them at onboarding; Snap4ID configures them and holds the signing key | an Ed25519 public key (and your product ids) |
| **You run** | nothing | a server: see below |
| **Choose it when** | you have no backend, or don't need purchases server-side | policy requires checks on your infrastructure, or your backend must own the purchase record |
| **Set up** | [Snap4ID checks purchases](/set-up-payments/snap4id-checks/) | one of the two ways below |

### You check: our ready-made server, or your own backend code?

| | Our verifier server | Your own backend |
| --- | --- | --- |
| **How** | you deploy our ready-made verifier server (configuration only); the Snap4ID page sends the receipt to it, it validates it and sends Snap4ID a signed unlock request | your app sends the receipt to your server, which checks it (optionally with our verifier library) and calls our unlock API |
| **You write** | no code: environment variables and two configuration files | an endpoint behind your user authentication |
| **Your app** | the same as when Snap4ID checks | hands the receipt to your server (`onVerifyPurchase`) |
| **Set up** | [You check: our verifier server](/set-up-payments/our-verifier-server/) | [You check: your own backend](/set-up-payments/your-backend/) |

Snap4ID records your choice in your partner configuration, and your app must match it (the React Native component
reports `trust_mode_mismatch` otherwise).

## Pick a combination

| Your app | Snap4ID checks | You check: our verifier server | You check: your own backend |
| --- | --- | --- | --- |
| **React Native** | the least code. [Quickstart](/integrate/react-native/) → [Snap4ID checks](/set-up-payments/snap4id-checks/) | [Quickstart](/integrate/react-native/) → [our verifier server](/set-up-payments/our-verifier-server/) | [Quickstart](/integrate/react-native/) + `onVerifyPurchase` → [your own backend](/set-up-payments/your-backend/) |
| **Native (iOS / Android / Flutter)** | your app hands the receipt to the page. [Native host](/integrate/native-app/) → [Snap4ID checks](/set-up-payments/snap4id-checks/) | the same, the page sends it to your server. [Native host](/integrate/native-app/) → [our verifier server](/set-up-payments/our-verifier-server/) | your app sends the receipt to your server. [Native host](/integrate/native-app/) → [your own backend](/set-up-payments/your-backend/) |

Not sure? Let Snap4ID check purchases first: switching later changes only who checks the receipt.

:::tip[Next step]
Read [how the flow works](/how-it-works/flow/), or go straight to the
[React Native component](/integrate/react-native/) or [any native app](/integrate/native-app/).
:::
