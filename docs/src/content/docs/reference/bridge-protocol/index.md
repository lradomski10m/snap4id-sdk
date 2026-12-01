---
title: Bridge protocol
description: The host bridge protocol 1.0 between the Snap4ID page and your app - transport, envelope, versioning, message overview and package entry points.
documents: [embed-protocol]
sidebar:
  label: Bridge protocol
  order: 1
---

The Snap4ID page and your app talk over the WebView in JSON envelopes. `@snap4id-sdk/embed-protocol` declares every
message once (TypeScript types, Zod validators, JSON Schemas); the React Native component implements the host side,
and a [native host](/integrate/native-app/) implements it from the same contract. Every field:
[bridge messages](/reference/bridge-protocol/messages/). Every code: [error codes](/reference/errors/).

## Transport

| Direction | How |
| --- | --- |
| page → host | the page calls `window.Snap4IdHost.postMessage(json)`, defined by the **shim** your host injects at document start; the shim forwards the string to your native code |
| host → page | your host evaluates `window.__snap4idHostDeliver(json)`; the shim queues messages until the page calls `Snap4IdHost.ready()` |

`hostShimSource(postExpression)` builds the shim; only the post expression differs per stack (React Native
`window.ReactNativeWebView.postMessage(json)`, iOS `webkit.messageHandlers.<name>.postMessage(json)`, Android
`<object>.postMessage(json)`). `deliverScript(json)` builds the deliver call. Ready-made shims:
[iOS](/integrate/native-app/ios/#the-shim), [Android](/integrate/native-app/android/#the-shim). A shim that arrives a
moment late is tolerated: the page waits up to 1.5 s before showing "no bridge".

## Envelope

```json
{ "v": 1, "id": "<uuid>", "type": "<message type>", "payload": {}, "replyTo": "<id of the request, optional>" }
```

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `v` | `1` | yes | Envelope version; anything else is refused (`unsupported_protocol`) |
| `id` | string | yes | Unique per message (a UUID) |
| `type` | string | yes | The message type, below |
| `payload` | object | yes | Validated per `type` |
| `replyTo` | string |  | The `id` being answered: on the host `hello` and `price.result` (both answer the page `hello`) and on `purchase.result` to a request |

## Who checks the purchase (trust mode)

The protocol calls who checks purchases the **trust mode**; the page reports it in its `hello` (`trustMode`):

| Your setup | Trust mode |
| --- | --- |
| [Snap4ID checks purchases](/set-up-payments/snap4id-checks/) and [You check: our verifier server](/set-up-payments/our-verifier-server/) | `verifier`: the page sends the receipt to a verifier URL (Snap4ID's, or your server's); the verifier validates it and calls the Partner API `unlock`, signed with the key it holds |
| [You check: your own backend](/set-up-payments/your-backend/) | `backend`: the host hands the receipt to your backend, which validates it and calls the Partner API `unlock`, signed with your key |

## Versioning

The protocol version is `"1.0"`, exchanged in `hello`. Same major = compatible; another major ends the session with
a fatal `unsupported_protocol`. Minor versions are additive: unknown payload keys are dropped, never rejected, and new
error codes may appear (treat an unknown non-fatal code as a log line).

## Messages

| Page → host | | Host → page | |
| --- | --- | --- | --- |
| [`hello`](/reference/bridge-protocol/messages/#hello) | always first; names your product | [`hello`](/reference/bridge-protocol/messages/#hello-1) | reply to the page `hello` |
| [`job.created`](/reference/bridge-protocol/messages/#jobcreated) | a new job | [`price.result`](/reference/bridge-protocol/messages/#priceresult) | your store price, after your `hello` |
| [`purchase.request`](/reference/bridge-protocol/messages/#purchaserequest) | sell the photo | [`purchase.result`](/reference/bridge-protocol/messages/#purchaseresult) | reply to a request, or unsolicited |
| [`job.completed`](/reference/bridge-protocol/messages/#jobcompleted) | paid, files ready | [`back`](/reference/bridge-protocol/messages/#back) | system back gesture |
| [`artifact.save`](/reference/bridge-protocol/messages/#artifactsave), [`artifact.share`](/reference/bridge-protocol/messages/#artifactshare) | Save / Share tapped | [`consent.changed`](/reference/bridge-protocol/messages/#consentchanged) | analytics choice changed |
| [`stepChanged`](/reference/bridge-protocol/messages/#stepchanged), [`canGoBack`](/reference/bridge-protocol/messages/#cangoback), [`close`](/reference/bridge-protocol/messages/#close) | navigation | [`error`](/reference/bridge-protocol/messages/#error-1) | `invalid_message`, `unsupported_protocol` |
| [`error`](/reference/bridge-protocol/messages/#error) | a page error | | |

## Shared types

- `Money` = `{ amount_minor, currency }`: integer minor units and an ISO 4217 code, for example
  `{ "amount_minor": 1999, "currency": "PLN" }`.
- `Receipt`: `app-store` (StoreKit 2 JWS), `play` (purchase data + signature) or `fake` (tests only), see
  [receipts](/reference/bridge-protocol/messages/#receipts).
- `consent` = `{ statistics?, marketing? }`: analytics only when `statistics` is `true`; marketing is never used.

## Package entry points

| Entry | Runs in | Contents |
| --- | --- | --- |
| `@snap4id-sdk/embed-protocol` | anywhere | versions, schemas, `parseWebToHost` / `parseHostToWeb` (never throw), `createWebToHost` / `createHostToWeb`, error codes, receipts, `storeBindingFor`, consent rules, host overrides, `hostShimSource`, `deliverScript` |
| `@snap4id-sdk/embed-protocol/page` | browser | `createPageBridge`, the page side of the transport |
| `@snap4id-sdk/embed-protocol/node` | Node | Partner API request signing (`signRequest`, `verifyRequest`), webhook signing, test keys |
