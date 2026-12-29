// Partner-facing notes for every error code (read by generate-reference.mjs). A code in a source table without a note
// here fails the generator, and so does a note for a code that no longer exists.

/** Bridge `error` codes (embed-protocol schema/error-codes.json). */
export const ERROR_NOTES = {
  embed_unavailable: {
    meaning:
      'Your partner embed configuration is missing, disabled or invalid (unknown partner id, unsupported locale or document). Sent right after the page `hello`, which then has no `trustMode`.',
    action: 'Check the partner id; ask Snap4ID to enable embedding for it.',
  },
  handshake_timeout: {
    meaning: 'The host never answered the page `hello`.',
    action: 'The bridge shim was not injected at document start, or page messages are not forwarded to your code.',
  },
  unsupported_protocol: {
    meaning: 'The envelope `v` is not 1, or the other side speaks another protocol major version.',
    action: 'Update the SDK (or your native host) to the current protocol.',
  },
  job_not_found: {
    meaning: 'A resumed job id is unknown or belongs to another partner.',
    action: 'Drop the job from your list.',
  },
  processing_failed: {
    meaning: 'The photo could not be processed.',
    action: 'Nothing to do: the user can start again in the page, and nothing was charged.',
  },
  unlock_rejected: {
    meaning:
      'The purchase was refused for good (invalid receipt, wrong product or environment, transaction already used).',
    action: 'Do not deliver; check your store setup and the store details Snap4ID holds for you.',
  },
  duplicate_purchase: {
    meaning: 'The job was already paid with another transaction. Carries `paymentRef`.',
    action: '**Refund** this purchase. The component reports it to `onError` with `jobId` and `transactionId`.',
  },
  artifacts_unavailable: {
    meaning: 'The files were still not ready 30 s after payment.',
    action: 'Nothing to do: the page keeps waiting and delivers when they are.',
  },
  maintenance: {
    meaning: 'Snap4ID is temporarily in maintenance.',
    action: 'Ask the user to try again later.',
  },
  invalid_message: {
    meaning: 'Reply to a message that failed validation and expected an answer.',
    action: 'A bug in the sender: log it with the message type.',
  },
};

/** The component's own `onError` codes (app-embed src/core/errors.ts). */
export const COMPONENT_ERROR_NOTES = {
  trust_mode_mismatch: {
    meaning:
      '`onVerifyPurchase` is set (your own backend checks) but your configuration has the page check purchases (Snap4ID or your verifier server), or the reverse (the page reports its trust mode in `hello`).',
    action: 'Make the app match your setup: [choose your app setup](/choose-your-setup/).',
  },
  origin_rejected: {
    meaning: 'The flow was asked to open a URL outside the origin policy.',
    action: 'Leave `origin` unset in release builds; in development use `127.0.0.1`, `10.0.2.2` or a LAN address.',
  },
  configuration_invalid: {
    meaning: 'The client config is invalid; the message names the field.',
    action: 'Fix the config.',
  },
  save_failed: {
    meaning: 'Saving a file failed (permission, storage).',
    action: 'Show your own message.',
  },
  share_failed: {
    meaning: 'Sharing a file failed.',
    action: 'Show your own message.',
  },
  purchase_callback_failed: {
    meaning: 'Your `onPurchaseRequest`, `onConfirmPurchase` or `onVerifyPurchase` threw.',
    action: 'Fix the callback. A thrown purchase request counts as failed; the other two are retried.',
  },
  orphan_purchase: {
    meaning:
      'An unfinished store purchase with no record in the component (for example, app data was cleared). It is left unfinished.',
    action: 'Check it in your store console; refund it if no job was delivered for it.',
  },
  storage_corrupt: {
    meaning: 'One of the component’s records was unreadable and set aside.',
    action: 'Report it to Snap4ID support with the job id.',
  },
  price_unavailable: {
    meaning:
      'The page asked for the store price of your product and the component has none (`message` names the product id and platform): no id for this store, the store does not know it, or a store error. The page shows no price; the purchase still works.',
    action:
      'Check the product id you gave Snap4ID for this store matches your store product (and that it is active / in your StoreKit file); with your own store code, implement `getPrice`.',
  },
};

/** Purchase verifier answers (purchase-verifier src/codes.ts). */
export const VERIFIER_NOTES = {
  invalid_receipt: 'Signature, certificate chain, app, purchase state, or a test receipt where none is accepted.',
  binding_mismatch: 'The receipt is not bound to `payment_ref`, or the job is not yours.',
  unknown_product: 'The product id is not among the products Snap4ID holds for you.',
  environment_not_allowed:
    'The store environment is refused here (for example, sandbox in production without an App Review window).',
  payment_ref_mismatch: 'The payment ref was not issued for this job.',
  invalid_request: 'The request body is malformed.',
  unknown_partner: 'No configuration for this partner id.',
  app_check_failed: 'The page could not prove it is the genuine Snap4ID page.',
  origin_not_allowed: 'The request came from an origin that is not allowed.',
  not_found: 'Unknown path.',
  method_not_allowed: 'Wrong HTTP method for the path.',
  transaction_already_used: 'The transaction already unlocked another job. Do not deliver for it.',
  already_paid: 'The job was paid by another transaction: the page reports `duplicate_purchase`. Refund this one.',
  job_not_payable: 'The job is not waiting for a store payment.',
  request_too_large: 'The body is over 64 KiB.',
  internal_error: 'Configuration or key unreadable on the verifier side.',
  unlock_failed: 'Snap4ID could not be reached to unlock the job.',
};

/** Partner API codes: the OpenAPI error examples, then the client-side codes of @snap4id-sdk/partner-api. */
export const PARTNER_API_NOTES = {
  invalid_request: 'Fix the request body (the client validates it before sending).',
  payment_ref_mismatch: 'The payment ref was not issued for this job: send the ref from the same `purchase.request`.',
  invalid_platform:
    'The `platform` does not fit the job: send the store platform for a photo made in an app, `web` for one made on your website.',
  unknown_product: 'Tell Snap4ID about the new product id (keep retired ones listed for 30 days).',
  environment_not_allowed: 'Wrong store environment for this deployment, or `platform` and `environment` disagree.',
  unauthorized: 'Key id, key, partner id or clock skew (over 5 minutes). Never retried.',
  not_found: 'Wrong job id, or not your job.',
  transaction_already_used:
    'The transaction unlocked another job: do not deliver for it. Website grants: wait a second and try once more first, because a grant that was just freed can get this answer for a moment.',
  already_paid:
    'The job was paid by another transaction. Apps: **refund** this purchase. Websites: your grant was not used and is free again for another photo.',
  job_not_payable: 'The job does not wait for a store payment: do not charge.',
  server_error: 'Snap4ID answered `5XX` after the client’s retries: keep the purchase and retry later.',
  timeout: 'No answer in time after retries: keep the purchase and retry later.',
  network: 'Snap4ID unreachable after retries: keep the purchase and retry later.',
  aborted: 'Your `AbortSignal` cancelled the call.',
  invalid_response: 'The answer did not match the contract: report it with `requestId`.',
  unexpected_response: 'A status / code pair outside the contract: report it with `requestId`.',
  invalid_argument: 'The client was called with invalid arguments (checked before sending).',
};
