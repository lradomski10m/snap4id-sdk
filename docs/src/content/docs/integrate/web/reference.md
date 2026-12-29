---
title: The web script
description: Reference of the website script and React component - attributes, options, events, errors, continuing a photo, browsers and limits.
documents: [web-embed]
sidebar:
  label: Web script
---

The script, the npm package `@snap4id-sdk/web-embed` and its React component. New here?
[Get started](/integrate/web/).

## HTML attributes

| Attribute | Meaning |
| --- | --- |
| `data-snap4id` | your partner id (required) |
| `data-unlock-url` | your unlock endpoint; needed when you unlock |
| `data-display` | `modal` (default): a window over the page. `inline`: inside the element ([ways to show it](/integrate/web/ways-to-show/)) |
| `data-label` | the button's text |
| `data-job-id` | open this job instead of a new one |

On a `<button data-snap4id="…">` the script uses your button. In any other element it adds one (inline display shows
Snap4ID right away). Elements added later are picked up too, except inside your own shadow roots: there, use
`Snap4ID.mount`. Mistakes in the attributes are reported in the browser console.

## JavaScript

`Snap4ID.open(options)` opens the window; `Snap4ID.mount(element, options)` shows Snap4ID inside an element. From npm,
they are `open` and `mount`. Both return a handle. A wrong option throws.

| Option | Meaning |
| --- | --- |
| `partnerId` | your partner id (required) |
| `unlockUrl` | your unlock endpoint: same origin, or `https` |
| `unlockHeaders` | returns extra headers, for example a CSRF token; called for every attempt |
| `unlock` | your own function instead of `unlockUrl` (not both) |
| `jobId` | open this job; empty means none |
| `consent` | `{ statistics: true }` switches analytics on; without it they are off |
| `theme` | [theme tokens](/customize/theme/#tokens), read when the window opens |
| `copy` | [your texts](/customize/texts/#copy-ids) inside the page |
| `onJobCreated`, `onCompleted`, `onClose`, `onError` | [events](#events) |
| `origin` | npm only, for tests; default `https://snap4.id` |

```ts
import { open, type UnlockReply, type UnlockRequest } from '@snap4id-sdk/web-embed';

declare function askMyServer(jobId: string, paymentRef: string): Promise<boolean>;

// Defined once, outside the click handler: an unfinished photo is remembered per function.
const unlock = async ({ jobId, paymentRef }: UnlockRequest): Promise<UnlockReply> =>
  (await askMyServer(jobId, paymentRef)) ? { status: 'unlocked' } : { status: 'denied' };

const handle = open({
  partnerId: 'your-partner-id',
  unlock,
  theme: { 'color.accent.primary': '#a855f7' },
  copy: { 'payment.order': { pl: 'Pobierz zdjęcie', 'en-us': 'Get the photo' } },
});

handle.setConsent({ statistics: true }); // the user changed their choice
```

An `unlock` function gets `{ jobId, paymentRef }` and returns `{ status: 'unlocked' | 'pending' | 'denied' }`. It has
20 s and is retried when it throws, so it **must be safe to repeat**. With `open`, **pass the same function each time**,
or pass `jobId`: a new `async () => …` in every click starts a new photo instead of continuing.

| Handle | Does |
| --- | --- |
| `close()` | closes, calls `onClose`, remembers an unfinished job |
| `destroy()` | removes everything silently and forgets the job |
| `setConsent({ statistics })` | passes a new consent to the page |

One window is open at a time: a second `open` closes the first.

## Events

| Callback | DOM event | Data |
| --- | --- | --- |
| `onJobCreated` | `snap4id:job-created` | `{ jobId }` |
| `onCompleted` | `snap4id:completed` | `{ jobId, orderCode, artifacts }` |
| `onClose` | `snap4id:close` | `{ jobId? }` |
| `onError` | `snap4id:error` | `{ code, message, fatal, jobId? }` |

DOM events bubble from the element with `data-snap4id`, or the one you gave to `mount`; the data is in `event.detail`.

```js
document.addEventListener('snap4id:completed', (event) => console.log(event.detail.orderCode));
```

`onCompleted` is **not proof of payment**: 
[check on your server](/integrate/web/payments/#how-you-know-that-a-photo-is-paid). Each artifact is `{ code, title, mimeType, filename, url, expiresAt }`.

## Errors

| Code | Meaning | What to do |
| --- | --- | --- |
| `origin_not_allowed` | this site is not on your list, and the page loaded far enough to say so | ask Snap4ID to [add it](/integrate/web/security/#allowed-sites) |
| `embed_unavailable` | unknown partner id, or websites are not set up for it | check the id; ask Snap4ID |
| `verification_failed` | the browser could not be verified. The page reloads itself once, then shows "We couldn't verify your browser" with **Try again** | nothing: there is nothing for you to fix |
| `load_timeout` | nothing loaded in 20 s: this site is not on your list (the browser blocks the page), your security headers block it, or the browser is too old | check [allowed sites](/integrate/web/security/#allowed-sites) and your [security headers](/integrate/web/security/#your-security-headers); the user can try again |
| `unlock_not_configured` | you unlock, but no unlock URL or function was given | add `data-unlock-url` or `unlockUrl` |

These are fatal. The page's own codes, such as `processing_failed` or `job_not_found`, arrive the same way: see
[error codes](/reference/errors/#bridge-error-message).

## React

`<Snap4ID>` from `@snap4id-sdk/web-embed/react` takes all the options, plus `display`, `label`, `className` and
`style`. With `display="inline"` it renders a `<div>`, otherwise a button.

```tsx
import { Snap4ID } from '@snap4id-sdk/web-embed/react';

export function Photo({ statistics }: { statistics: boolean }) {
  return (
    <Snap4ID
      partnerId="your-partner-id"
      unlockUrl="/api/photo/unlock"
      display="inline"
      consent={{ statistics }}
      onCompleted={({ orderCode }) => console.log(orderCode)}
    />
  );
}
```

Callbacks are always the latest ones. A new `consent` reaches the open page. Unmounting removes everything.

Each component remembers its own unfinished photo. When one component shows another person, give it that person's `key`.
A new `jobId` opens that job; clearing `jobId` leaves the photo on screen.

## Continuing a photo

- **Closed and opened again** on the same page: the user continues where they were.
- **After a page reload**, or after the photo is finished: a new photo. To continue across reloads or devices, save the
  id from `onJobCreated` for your user and pass it as `jobId` or `data-job-id`.
- **With your own `unlock` function** in `open`: only when you pass the same function again, or the `jobId`.
- **A `jobId` that no longer works** (`job_not_found`, `processing_failed`) is ignored until the page is reloaded, so the
  user continues the new photo.
- **Several people on one page** (for example, two children of one parent): call `destroy()` between them, or pass each
  one's `jobId`. With HTML attributes only, replace the element or reload the page.

## Browsers and limits

- Chrome and Edge 111, Firefox 115, Safari and iOS 16.4, or newer. Apple Pay needs Safari 17.
- The phone's **Back** button leaves your page; it does not close the window.
- `file://` pages do not work.
- Chromium logs "Unrecognized feature: 'web-share'". It is harmless.

:::tip[Next step]
[Test and launch](/integrate/web/launch/).
:::
