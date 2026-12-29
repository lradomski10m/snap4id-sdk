# @snap4id-sdk/embed-protocol

The embed protocol 1.0 contract between the Snap4ID page and its host (a host app with the page in a WebView, or the
script on a partner's website with the page in an iframe), and the signing
schemes a partner backend uses with Snap4ID: every bridge message, error code, receipt, the payment-ref binding,
Partner API signing v1 and the `job.paid` webhook signature. React Native hosts get it through `app-embed`; native hosts
(iOS, Android, Flutter) implement it from the reference:
[bridge protocol](../../../docs/src/content/docs/reference/bridge-protocol/index.md),
[messages](../../../docs/src/content/docs/reference/bridge-protocol/messages.mdx),
[native app integration](../../../docs/src/content/docs/integrate/native-app/index.md).

## API summary

| Entry point                                 | Runs in                                | Contents                                                                                                                                                                                                                                                                                |
| ------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@snap4id-sdk/embed-protocol`      | anywhere (React Native, browser, Node) | versions, message schemas, `parseWebToHost` / `parseHostToWeb`, `createWebToHost` / `createHostToWeb`, error codes, receipts and `storeBindingFor`, `Money`, consent and capability rules, host overrides (`HOST_COPY_IDS`, `parseHostCopy`, `hostCopyText`), the transport shim source |
| `@snap4id-sdk/embed-protocol/page` | browser                                | the page side: `detectHost`, `createPageBridge` (in a host app), `openWebTransport` + `checkParentOrigin` (in an iframe)                                                                                                                                                                |
| `@snap4id-sdk/embed-protocol/web-host` | browser | the partner page's side, for the script: `createWebHost`, frames, codes, constants. No Zod: `src/web/validate.ts` checks messages against `src/generated/web-schemas.ts` (`npm run schema` writes it) |
| `@snap4id-sdk/embed-protocol/node` | Node                                   | Partner API signing v1 (`signRequest`, `verifyRequest`, nonce store), webhook signing, test keys                                                                                                                                                                                        |

Two payload sets, one per surface: `app` (the default) and `web`. The transport decides which one applies, never the
message: `parseWebToHost(raw, Surface.web)`, `createHostToWeb(type, payload, { surface: Surface.web })`, and the types
`WebToHostPayload<T, 'web'>`. On the web, three small frames (`ready`, `connect`, `refused`) come before `hello`; the
page answers no site that `checkParentOrigin` refuses.

`schema/` holds the generated JSON Schemas of every message (`schema/web/`: the frames and the payloads that
differ on the web; also published: `@snap4id-sdk/embed-protocol/schema/*`).

## Develop

From this folder: `npm test` (Vitest; a test fails when `schema/` drifts from the code, and the signing test vectors of
the repository's `contracts/` are replayed), `npm run typecheck`, `npm run build` (`dist/`), `npm run schema`
(regenerates `schema/`).
