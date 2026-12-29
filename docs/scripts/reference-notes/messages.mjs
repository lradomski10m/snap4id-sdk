// Partner-facing documentation of every bridge message (read by generate-reference.mjs): a summary, badges, a
// description per payload field (every schema field needs one), an example payload (validated against the schema) and
// a TypeScript snippet. Keys are `<schema folder>/<message type>`.

const JOB = 'eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42';
const REF = '3b241101-e2bb-4255-8caf-4136c566a962';
const PAGE_HELLO_ID = 'a3c5e1f0-4d2b-4c8e-9f1a-2b3c4d5e6f70';
const REQUEST_ID = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f';
const id = (n) => `0b8f5c2e-7a41-4d3b-9e6c-${String(n).padStart(12, '0')}`;

const parse = (type, body) => `import { parseWebToHost } from '@snap4id-sdk/embed-protocol';

const parsed = parseWebToHost(JSON.parse(raw)); // never throws
if (parsed.ok && parsed.message.type === '${type}') {
${body
  .trim()
  .split('\n')
  .map((l) => '  ' + l)
  .join('\n')}
}`;

const send = (body) => `import { createHostToWeb, deliverScript } from '@snap4id-sdk/embed-protocol';

${body.trim()}
webView.evaluateJavaScript(deliverScript(JSON.stringify(message))); // your WebView's "run script" call`;

export const MESSAGE_DOCS = {
  // --- page → host ---------------------------------------------------------------------------------------------
  'page-to-host/hello': {
    order: 1,
    summary:
      'Always the first message. The page says who it is and which trust mode Snap4ID has on file for you; answer with the [host `hello`](#hello-1) within the handshake time, or the page shows `handshake_timeout`.',
    badges: ['Page → host', 'Always first', 'Answer: host <code>hello</code>'],
    fields: {
      protocolVersion: 'The page’s protocol version (`1.0`). Same major ⇒ compatible.',
      page: 'What the page was opened for.',
      'page.partnerId': 'Your partner id, from the URL.',
      'page.jobId': 'Set when the page was opened to resume a job (`/embed/{partnerId}/job/{jobId}`).',
      trustMode:
        '`verifier` (the page has the receipt checked: Snap4ID, or your verifier server) or `backend` (your own backend checks and unlocks). Check it matches your app; absent when your configuration is unavailable (then `embed_unavailable` follows).',
      productIds:
        'The product the page sells: your in-app purchase item, one store product id per store, as you gave them to Snap4ID at onboarding. Look up the price of the id for your store and answer with [`price.result`](#priceresult) after your `hello`. Absent when your configuration is unavailable.',
      'productIds.ios': 'Your App Store product id.',
      'productIds.android': 'Your Google Play product id.',
    },
    example: {
      id: PAGE_HELLO_ID,
      payload: {
        protocolVersion: '1.0',
        page: { partnerId: 'your-partner-id' },
        trustMode: 'verifier',
        productIds: { ios: 'pl.example.app.idphoto', android: 'pl.example.app.idphoto' },
      },
    },
    ts: parse(
      'hello',
      `const { protocolVersion, trustMode, productIds } = parsed.message.payload;
if (!isCompatibleProtocol(protocolVersion)) return closeWith('unsupported_protocol');
if (trustMode && trustMode !== myTrustMode) return fail('trust_mode_mismatch');
replyHello(parsed.message.id); // see host hello: answer at once
if (productIds) replyPrice(parsed.message.id, productIds.ios); // see price.result: after the hello`,
    ),
  },
  'page-to-host/job.created': {
    order: 2,
    summary: 'A new job exists. Store its id if you want to reopen the job later (`/embed/{partnerId}/job/{jobId}`).',
    badges: ['Page → host', 'No reply'],
    fields: { jobId: 'The new job’s id.' },
    example: { id: id(2), payload: { jobId: JOB } },
    ts: parse('job.created', 'await myJobs.add(parsed.message.payload.jobId);'),
  },
  'page-to-host/purchase.request': {
    order: 3,
    summary:
      'The user pressed the order button. Buy `productId` in the store **bound to `paymentRef`** and answer with one [`purchase.result`](#purchaseresult) carrying `replyTo` = this message’s `id`. One request per `paymentRef`.',
    badges: ['Page → host', 'Answer: <code>purchase.result</code>'],
    fields: {
      jobId: 'The job being paid.',
      productId: 'The store product to buy (one of the product ids Snap4ID holds for you).',
      paymentRef: 'Fresh per request. Binds the store purchase to this job.',
      storeBinding: 'What to put into the store purchase; both fields equal `paymentRef`.',
      'storeBinding.appAccountToken': 'App Store: pass as the purchase option `appAccountToken`.',
      'storeBinding.obfuscatedProfileId': 'Google Play: pass as `obfuscatedProfileId` in the billing flow params.',
    },
    example: {
      id: REQUEST_ID,
      payload: {
        jobId: JOB,
        productId: 'pl.example.app.idphoto',
        paymentRef: REF,
        storeBinding: { appAccountToken: REF, obfuscatedProfileId: REF },
      },
    },
    ts: parse(
      'purchase.request',
      `const { jobId, productId, paymentRef, storeBinding } = parsed.message.payload;
const outcome = await store.buy(productId, { appAccountToken: storeBinding.appAccountToken });
reply('purchase.result', { jobId, paymentRef, ...outcome }, { replyTo: parsed.message.id });`,
    ),
    notes:
      'A receipt that is not bound to the `paymentRef` is refused (`binding_mismatch`). Keep the purchase **unfinished** until the job is unlocked: see [store purchases](/set-up-payments/store-purchases/#finish-after-the-unlock).',
  },
  'page-to-host/job.completed': {
    order: 4,
    summary:
      'The job is paid and every file has a link. Sent once per page load and again whenever a paid job is reopened, so store it **idempotently by `jobId`** and copy the files: links expire with the job.',
    badges: ['Page → host', 'At least once', 'Unlock evidence'],
    fields: {
      jobId: 'The paid job.',
      orderCode: 'Six-character order code; shown to the user and quoted to support.',
      artifacts:
        'Every deliverable file, whatever the done screen shows. What they are: [receiving the files](/how-it-works/receiving-files/).',
      'artifacts[].code': 'Stable artifact code (for example the main photo, the print sheet, the transparent PNG).',
      'artifacts[].title': 'Title in the session locale.',
      'artifacts[].mimeType': '`image/jpeg`, `image/png` or `application/pdf`.',
      'artifacts[].filename': 'A safe file name to save under.',
      'artifacts[].url':
        'Time-limited signed HTTPS download URL, usually on `storage.googleapis.com`. Treat it as opaque: do not parse or rewrite it, do not assume a host.',
      'artifacts[].expiresAt': 'When the link (and the job) expires: 30 days after creation.',
    },
    example: {
      id: id(4),
      payload: {
        jobId: JOB,
        orderCode: '7K3M9Q',
        artifacts: [
          {
            code: 'photo-main',
            title: 'Zdjęcie do dowodu',
            mimeType: 'image/jpeg',
            filename: 'snap4id-photo.jpg',
            url: 'https://storage.googleapis.com/example-bucket/…/photo.jpg?GoogleAccessId=…&Expires=…&Signature=…',
            expiresAt: '2026-12-24T12:00:00.000Z',
          },
        ],
      },
    },
    ts: parse(
      'job.completed',
      `const { jobId, artifacts } = parsed.message.payload;
if (!(await delivered.has(jobId))) {
  await copyFiles(artifacts); // keep the files, not the links
  await delivered.add(jobId);
}
await finishPurchaseFor(jobId); // verifier trust: this is the unlock evidence`,
    ),
  },
  'page-to-host/artifact.save': {
    order: 5,
    summary: 'The user tapped Save on a file. Sent only when your host `hello` granted `capabilities.save`.',
    badges: ['Page → host', 'Needs <code>capabilities.save</code>'],
    fields: { jobId: 'The job.', code: 'The artifact `code` from `job.completed`.' },
    example: { id: id(5), payload: { jobId: JOB, code: 'photo-main' } },
    ts: parse('artifact.save', 'await saveToPhotos(parsed.message.payload.jobId, parsed.message.payload.code);'),
  },
  'page-to-host/artifact.share': {
    order: 6,
    summary: 'The user tapped Share on a file. Sent only when your host `hello` granted `capabilities.share`.',
    badges: ['Page → host', 'Needs <code>capabilities.share</code>'],
    fields: { jobId: 'The job.', code: 'The artifact `code` from `job.completed`.' },
    example: { id: id(6), payload: { jobId: JOB, code: 'photo-main' } },
    ts: parse('artifact.share', 'await openShareSheet(parsed.message.payload.jobId, parsed.message.payload.code);'),
  },
  'page-to-host/stepChanged': {
    order: 7,
    summary: 'The flow moved to another step. Show `title` in your own header (the page has no chrome of its own).',
    badges: ['Page → host', 'No reply'],
    fields: {
      step: 'The current step.',
      title: 'A title for your header, in the session locale (overridable for `capture` and `done`).',
    },
    example: { id: id(7), payload: { step: 'payment', title: 'Zamówienie' } },
    ts: parse('stepChanged', 'header.setTitle(parsed.message.payload.title ?? defaultTitle);'),
  },
  'page-to-host/canGoBack': {
    order: 8,
    summary:
      'Whether the page can go back. While `true`, send [`back`](#back) on the system back gesture instead of closing.',
    badges: ['Page → host', 'No reply'],
    fields: { canGoBack: 'The page has a step to go back to.' },
    example: { id: id(8), payload: { canGoBack: true } },
    ts: parse('canGoBack', 'pageCanGoBack = parsed.message.payload.canGoBack;'),
  },
  'page-to-host/close': {
    order: 9,
    summary: 'The user is done ("Back" on the done screen, or the end of done screen `none`). Close the flow screen.',
    badges: ['Page → host', 'No reply'],
    fields: {},
    example: { id: id(9), payload: {} },
    ts: parse('close', 'navigation.goBack();'),
  },
  'page-to-host/error': {
    order: 10,
    summary:
      'Something went wrong in the page. A fatal code ends the session; close the flow. Codes and actions: [error codes](/reference/errors/).',
    badges: ['Page → host', 'No reply'],
    fields: {
      code: 'One of the [bridge error codes](/reference/errors/#bridge-error-message).',
      fatal: 'Fixed per code. `true` ends the session.',
      message: 'For logs only; never show it to the user.',
      paymentRef: 'Only with `duplicate_purchase`: the purchase to refund.',
    },
    example: { id: id(10), payload: { code: 'duplicate_purchase', fatal: false, paymentRef: REF } },
    ts: parse(
      'error',
      `const { code, fatal, paymentRef } = parsed.message.payload;
if (code === 'duplicate_purchase') await refunds.record(paymentRef);
if (fatal) closeFlow();`,
    ),
  },

  // --- host → page ---------------------------------------------------------------------------------------------
  'host-to-page/hello': {
    order: 1,
    summary:
      'Your answer to the page `hello`, with `replyTo` = the page hello’s `id`. Tells the page what your app is and can do, the user’s consent, and optional cosmetic overrides.',
    badges: ['Host → page', 'Reply to page <code>hello</code>'],
    fields: {
      protocolVersion: 'Your protocol version: `1.0`.',
      platform: '`ios` or `android`; `test` only with a fake store (accepted only by test deployments).',
      appVersion: 'Your app version, for support.',
      consent: 'The user’s analytics consent. Absent ⇒ analytics off.',
      'consent.statistics': '`true` only if the user allowed statistics in your app.',
      'consent.marketing': 'Ignored: Snap4ID never uses marketing in embedded pages.',
      capabilities: 'What the done screen may offer. Absent ⇒ both `false`.',
      'capabilities.save': 'Show Save buttons (you handle `artifact.save`).',
      'capabilities.share': 'Show Share buttons (you handle `artifact.share`).',
      doneScreen: 'Override the done screen: `all` files, the `photo` only, or `none` (you show the files).',
      theme: 'Theme token → value overrides, see [theme](/customize/theme/). A wrong shape is ignored.',
      copy: 'Text overrides: copy id → `{ locale: text }`. Ids and limits: [texts](/customize/texts/). Invalid entries are dropped one by one.',
    },
    example: {
      id: id(21),
      replyTo: PAGE_HELLO_ID,
      payload: {
        protocolVersion: '1.0',
        platform: 'ios',
        appVersion: '4.2.0',
        consent: { statistics: true },
        capabilities: { save: true, share: true },
      },
    },
    ts: send(`const message = createHostToWeb(
  'hello',
  {
    protocolVersion: '1.0',
    platform: 'ios',
    appVersion: '4.2.0',
    consent: { statistics: userAllowedStatistics },
    capabilities: { save: true, share: true },
  },
  { replyTo: pageHello.id },
);`),
  },
  'host-to-page/price.result': {
    order: 2,
    summary:
      'The store price of the product the page named in its `hello` (`productIds`), for your store, so the page can show it on its order button. Send it after your `hello`, with `replyTo` = the page hello’s `id`: never hold the `hello` for the store. No price (no id for your store, the store does not know it, a store error) ⇒ send `products: {}`; the page then shows no price.',
    badges: ['Host → page', 'Reply to page <code>hello</code>, after your <code>hello</code>'],
    fields: {
      products: 'The price, keyed by the product id you looked up (the one for your store); empty when you have none.',
      'products.*.amount_minor': 'Price in minor units (grosze).',
      'products.*.currency': 'ISO 4217 code, upper case.',
      'products.*.display_price': 'The store’s localized price string, shown as is.',
    },
    example: {
      id: id(25),
      replyTo: PAGE_HELLO_ID,
      payload: {
        products: {
          'pl.example.app.idphoto': { amount_minor: 1999, currency: 'PLN', display_price: '19,99 zł' },
        },
      },
    },
    ts: send(`const productId = pageHello.payload.productIds?.ios; // your store's id
const product = productId ? await store.product(productId) : undefined; // your store's lookup
const message = createHostToWeb(
  'price.result',
  {
    products: product
      ? { [productId]: { display_price: product.displayPrice, amount_minor: product.priceMinor, currency: product.currency } }
      : {},
  },
  { replyTo: pageHello.id },
);`),
  },
  'host-to-page/purchase.result': {
    order: 3,
    summary:
      'The outcome of a `purchase.request` (`replyTo` = its `id`). Without `replyTo` it is an **unsolicited** result for the open job: a purchase that resolved later, such as an approved “Ask to Buy”.',
    badges: ['Host → page', 'Reply to <code>purchase.request</code>, or unsolicited'],
    fields: {
      jobId: 'The job from the request.',
      paymentRef: 'The `paymentRef` from the request.',
      status:
        '`succeeded` (bought), `pending` (waiting for approval), `cancelled` (by the user), `failed` (see `reason`), `busy` (another purchase is in progress).',
      receipt:
        'Trust mode `verifier`: the store receipt, required with `succeeded`. Trust mode `backend`: omit it; send `succeeded` only after your backend unlocked the job.',
      reason: 'Why it failed, for logs.',
      price: 'The store price you charged, if known (Google Play receipts carry no price).',
      'price.amount_minor': 'Minor units.',
      'price.currency': 'ISO 4217, upper case.',
    },
    example: {
      id: id(22),
      replyTo: REQUEST_ID,
      payload: {
        jobId: JOB,
        paymentRef: REF,
        status: 'succeeded',
        receipt: { kind: 'app-store', jws: 'eyJhbGciOiJFUzI1NiJ9.eyJ0cmFuc2FjdGlvbklkIjoiMjAwMDAwMDAwMSJ9.c2ln' },
        price: { amount_minor: 1999, currency: 'PLN' },
      },
    },
    ts: send(`const message = createHostToWeb(
  'purchase.result',
  { jobId, paymentRef, status: 'succeeded', receipt: { kind: 'app-store', jws: transaction.jwsRepresentation } },
  { replyTo: request.id },
);`),
  },
  'host-to-page/back': {
    order: 4,
    summary: 'The user made the system back gesture while the page reported `canGoBack: true`.',
    badges: ['Host → page', 'No reply'],
    fields: {},
    example: { id: id(23), payload: {} },
    ts: send(`const message = createHostToWeb('back', {});`),
  },
  'host-to-page/consent.changed': {
    order: 5,
    summary: 'The user changed their analytics choice in your app during the session.',
    badges: ['Host → page', 'No reply'],
    fields: {
      consent: 'The new consent.',
      'consent.statistics': '`true` only if the user allowed statistics.',
      'consent.marketing': 'Ignored.',
    },
    example: { id: id(24), payload: { consent: { statistics: false } } },
    ts: send(`const message = createHostToWeb('consent.changed', { consent: { statistics: false } });`),
  },
  'host-to-page/error': {
    order: 6,
    summary: 'Your host tells the page about a protocol problem. Only two codes may be sent this way.',
    badges: ['Host → page', 'No reply'],
    fields: {
      code: '`invalid_message` (a page message failed validation and expected a reply) or `unsupported_protocol`.',
      fatal: '`true` for `unsupported_protocol`, `false` for `invalid_message`.',
      message: 'For logs only.',
    },
    example: { id: id(25), replyTo: REQUEST_ID, payload: { code: 'invalid_message', fatal: false } },
    ts: send(
      `const message = createHostToWeb('error', { code: 'invalid_message', fatal: false }, { replyTo: bad.id });`,
    ),
  },

  // --- receipts ------------------------------------------------------------------------------------------------
  'receipts/app-store': {
    order: 1,
    summary: 'StoreKit 2: the signed transaction (`VerificationResult.jwsRepresentation`).',
    fields: { kind: 'Always `app-store`.', jws: 'The compact JWS of the transaction, as StoreKit returns it.' },
    example: { kind: 'app-store', jws: 'eyJhbGciOiJFUzI1NiJ9.eyJ0cmFuc2FjdGlvbklkIjoiMjAwMDAwMDAwMSJ9.c2ln' },
  },
  'receipts/play': {
    order: 2,
    summary: 'Google Play Billing: the purchase data and its signature, unchanged.',
    fields: {
      kind: 'Always `play`.',
      originalJson: '`Purchase.getOriginalJson()`, as returned.',
      signature: '`Purchase.getSignature()`, base64.',
    },
    example: {
      kind: 'play',
      originalJson:
        '{"orderId":"GPA.1234-5678-9012-34567","productId":"pl.example.app.idphoto","obfuscatedProfileId":"3b241101-e2bb-4255-8caf-4136c566a962"}',
      signature: 'bXlzaWduYXR1cmU=',
    },
  },
  'receipts/fake': {
    order: 3,
    summary: 'From the SDK’s fake store, for tests. Refused by production; accepted only by test deployments.',
    fields: {
      kind: 'Always `fake`.',
      testOnly: 'Always `true`.',
      transactionId: 'Fake transaction id.',
      productId: 'The product bought.',
      accountToken: 'The `paymentRef` the purchase was bound to.',
      purchasedAt: 'When it was “bought”.',
    },
    example: {
      kind: 'fake',
      testOnly: true,
      transactionId: 'fake-0001',
      productId: 'pl.example.app.idphoto',
      accountToken: REF,
      purchasedAt: '2026-11-24T12:00:00.000Z',
    },
  },
};

/**
 * The messages that exist only on a partner website, or differ there. Keys are `web/<schema folder>/<name>`. A frame's
 * example is the whole object; a message's is its envelope. The `v1.js` script sends and reads all of them, so they
 * have no code snippets.
 */
export const WEB_MESSAGE_DOCS = {
  'web/frames/ready': {
    order: 1,
    summary: 'The page in the iframe listens. It sends this to its parent window after every load.',
    badges: ['Page → script', 'Plain object'],
    fields: { snap4id: 'The frame type.', v: 'Handshake version.' },
    example: { snap4id: 'ready', v: 1 },
  },
  'web/frames/connect': {
    order: 2,
    summary:
      'The script’s answer to every `ready`, sent only to the Snap4ID origin. It tells the page which website embeds it, and messages start.',
    badges: ['Script → page', 'Plain object'],
    fields: { snap4id: 'The frame type.', v: 'Handshake version.' },
    example: { snap4id: 'connect', v: 1 },
  },
  'web/frames/refused': {
    order: 3,
    summary: 'The page stays closed for this load. The script reports the reason to `onError`.',
    badges: ['Page → script', 'Plain object'],
    fields: {
      snap4id: 'The frame type.',
      v: 'Handshake version.',
      reason: 'One of the [script’s error codes](/integrate/web/reference/#errors).',
    },
    example: { snap4id: 'refused', v: 1, reason: 'origin_not_allowed' },
  },
  'web/page-to-host/hello': {
    order: 1,
    summary: 'The first message after `connect`. The page says who it is and who unlocks the photo.',
    badges: ['Page → script', 'Always first', 'Answer: <code>hello</code>'],
    fields: {
      protocolVersion: 'The page’s protocol version (`1.0`). Same major ⇒ compatible.',
      page: 'What the page was opened for.',
      'page.partnerId': 'Your partner id.',
      'page.jobId': 'Set when the page was opened to continue a job.',
      payment:
        '`partner`: you unlock the photo, so the script needs your unlock address or function (`unlock_not_configured` without one). `snap4id`: the user pays in the window.',
    },
    example: {
      id: PAGE_HELLO_ID,
      payload: { protocolVersion: '1.0', page: { partnerId: 'your-partner-id' }, payment: 'partner' },
    },
  },
  'web/page-to-host/purchase.request': {
    order: 2,
    summary:
      'The user pressed the order button, and you unlock. The script [calls your endpoint](/integrate/web/your-backend/) with these two values and answers with `purchase.result`. There is no product and no store on a website.',
    badges: ['Page → script', 'Answer: <code>purchase.result</code>'],
    fields: { jobId: 'The job to unlock.', paymentRef: 'Fresh per request. Your backend sends it with the unlock.' },
    example: { id: REQUEST_ID, payload: { jobId: JOB, paymentRef: REF } },
  },
  'web/host-to-page/hello': {
    order: 1,
    summary: 'The script’s answer to the page `hello`, with `replyTo` = its `id`.',
    badges: ['Script → page', 'Reply to page <code>hello</code>'],
    fields: {
      protocolVersion: 'The script’s protocol version: `1.0`.',
      platform: 'Always `web`.',
      appVersion: 'The script’s version, for support.',
      display: 'How the page sits on your website: a window or inside the page.',
      consent: 'The user’s analytics consent. Absent ⇒ analytics off.',
      'consent.statistics': 'The `consent.statistics` option.',
      'consent.marketing': 'Ignored: Snap4ID never uses marketing in embedded pages.',
      theme: 'The `theme` option, see [theme](/customize/theme/). A wrong shape is ignored.',
      copy: 'The `copy` option: copy id → `{ locale: text }`, see [texts](/customize/texts/).',
    },
    example: {
      id: id(31),
      replyTo: PAGE_HELLO_ID,
      payload: {
        protocolVersion: '1.0',
        platform: 'web',
        appVersion: '1.0.0',
        display: 'modal',
        consent: { statistics: true },
      },
    },
  },
  'web/host-to-page/purchase.result': {
    order: 2,
    summary:
      'What your endpoint answered, with `replyTo` = the request’s `id`. It only chooses the screen the user sees: the photos are unlocked by your backend’s signed call.',
    badges: ['Script → page', 'Reply to <code>purchase.request</code>'],
    fields: {
      jobId: 'The job from the request.',
      paymentRef: 'The `paymentRef` from the request.',
      status: '`succeeded` (`unlocked`), `pending` (waits for approval), `failed` (see `reason`).',
      reason: 'Only with `failed`: `not_entitled` (`denied`) or `unlock_unavailable` (no usable answer).',
    },
    example: { id: id(32), replyTo: REQUEST_ID, payload: { jobId: JOB, paymentRef: REF, status: 'succeeded' } },
  },
};

/** Named string formats: a schema field whose pattern is listed here prints as the name. */
export const FORMATS = {
  'job id': {
    patterns: ['^(?:([a-z]{2})-)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'],
    rule: 'An optional two-letter zone, a dash, then a lower-case UUID.',
    example: JOB,
  },
  'payment ref': {
    patterns: ['^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'],
    rule: 'Lower-case UUID version 4.',
    example: REF,
  },
  'protocol version': { patterns: ['^(\\d+)\\.(\\d+)$'], rule: '`major.minor`.', example: '1.0' },
  'file name': {
    patterns: ['^(?!\\.+$)[\\w.-]+$'],
    rule: 'Letters, digits, `_`, `.` and `-`; not only dots.',
    example: 'snap4id-photo.jpg',
  },
  currency: { patterns: ['^[A-Z]{3}$'], rule: 'ISO 4217, upper case.', example: 'PLN' },
  'compact JWS': {
    patterns: ['^[\\w-]+\\.[\\w-]+\\.[\\w-]*$'],
    rule: 'Three base64url parts joined by dots.',
    example: 'eyJh.eyJ0.c2ln',
  },
  base64: { patterns: ['^[A-Za-z0-9+/]+={0,2}$'], rule: 'Standard base64 with padding.', example: 'bXlzaWduYXR1cmU=' },
};
