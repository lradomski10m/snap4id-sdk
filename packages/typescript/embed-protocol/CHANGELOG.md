# @snap4id-sdk/embed-protocol

## 1.1.0

- The web surface: message schemas and types for the page in an iframe on a website (`Surface.web`), the frames before
  `hello`, and the entry `./web-host` for the website's side. Apps are the default, and nothing changes for them.
- `./page`: `detectHost`, `openWebTransport` and `checkParentOrigin`.
- Types: `Platform` also has `web`, and `PurchaseRequest` is now a union. In an app, use `AppPlatform` and
  `StorePurchaseRequest`.

## 1.0.0

Initial release.
