---
title: Privacy and consent
description: What the embedded page collects, how analytics consent travels from your app, and what your terms must cover.
documents: [app-embed, embed-protocol]
sidebar:
  order: 5
---

## Analytics consent comes from your app

The embedded page shows no cookie banner and no consent dialog of its own. It runs Snap4ID analytics only when **your
app** says the user allowed statistics:

- your host `hello` carries `consent: { statistics: true }` only from the user's real choice in your app;
- absent or `false` ⇒ analytics stay off;
- if the user changes their choice during the session, send `consent.changed`;
- marketing is never used in embedded pages, whatever you send.

With the React Native component: `<Snap4IdFlow consent={{ statistics }}>`, updated when your consent state changes.

## Terms and privacy policy

Snap4ID shows no terms of its own in the embedded page: the user accepts **your** terms in your app. They must cover
Snap4ID processing the user's photo and the store purchase. Your privacy policy names Snap4ID as the service that
processes the photo.

## What stays where

- The photo and the job live at Snap4ID for **30 days**, then are deleted with their file links.
- Receipts go only to the receipt check (Snap4ID's verifier, or your backend); the bridge log the component exposes
  (`onBridgeMessage`) is redacted: no receipts, no store secrets, no signed link query strings. Keep bridge logs out of
  persistent storage in release builds.
- Your Partner API private key stays on your backend. Nothing secret is ever in the app.

:::tip[Next step]
Integrate: the [React Native component](/integrate/react-native/) or [any native app](/integrate/native-app/).
:::
