# @snap4id-sdk/embed-protocol

The embed protocol 1.0 contract between the Snap4ID page (in a host app's WebView) and the host app, and the signing
schemes a partner backend uses with Snap4ID: every bridge message, error code, receipt, the payment-ref binding,
Partner API signing v1 and the `job.paid` webhook signature. React Native hosts get it through `app-embed`; native hosts
(iOS, Android, Flutter) implement it from the reference:
[bridge protocol](../../../docs/src/content/docs/reference/bridge-protocol/index.md),
[messages](../../../docs/src/content/docs/reference/bridge-protocol/messages.mdx),
[native app integration](../../../docs/src/content/docs/integrate/native-app/index.md).

## API summary

| Entry point | Runs in | Contents |
| --- | --- | --- |
| `@snap4id-sdk/embed-protocol` | anywhere (React Native, browser, Node) | versions, message schemas, `parseWebToHost` / `parseHostToWeb`, `createWebToHost` / `createHostToWeb`, error codes, receipts and `storeBindingFor`, `Money`, consent and capability rules, host overrides (`HOST_COPY_IDS`, `parseHostCopy`, `hostCopyText`), the transport shim source |
| `@snap4id-sdk/embed-protocol/page` | browser | `createPageBridge`: the page side of the transport |
| `@snap4id-sdk/embed-protocol/node` | Node | Partner API signing v1 (`signRequest`, `verifyRequest`, nonce store), webhook signing, test keys |

`schema/` holds the generated JSON Schemas of every message (also published: `@snap4id-sdk/embed-protocol/schema/*`).

## Develop

From this folder: `npm test` (Vitest; a test fails when `schema/` drifts from the code, and the signing test vectors of
the repository's `contracts/` are replayed), `npm run typecheck`, `npm run build` (`dist/`), `npm run schema`
(regenerates `schema/`).
