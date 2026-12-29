# @snap4id-sdk/partner-api

## 1.1.0

- `unlock` takes `platform: 'web'` for photos made on your website (`WebUnlockInput`): no product and no receipt.
- `examples/web-unlock.ts` in the repository: spending a photo credit safely, ready to copy.
- New error `invalid_platform` (`InvalidPlatformError`).
- `job.paid` has `payment`: `partner`, or `snap4id` when the user paid Snap4ID. Then `payment_ref` is `null`, so check
  `payment` before you use it.
- Types: `UnlockInput` is now a union of `StoreUnlockInput` and `WebUnlockInput`.

## 1.0.0

Initial release.
