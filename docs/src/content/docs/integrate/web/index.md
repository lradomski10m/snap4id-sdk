---
title: Add Snap4ID to your website
description: One script and one div put ID photos into your web page - with plain HTML, from your own JavaScript, or with React.
documents: [web-embed]
sidebar:
  label: Get started
prev: false
---

Your visitors take an ID photo without leaving your site. Add one script and one `<div>`:

```html
<script src="https://snap4.id/web-embed/v1.js" async></script>

<div data-snap4id="your-partner-id" data-unlock-url="/api/photo/unlock"></div>
```

The script puts a **Take ID photo** button in the `<div>`. The button opens Snap4ID in a window over your page.

## What you need

- A **partner id**, and your site on your list of allowed sites. Snap4ID sets up both: [get your partner
  id](/go-live/onboarding/). Until then, [try the demo website](/try-it/#a-website).
- A decision: **who pays?**
  - **You unlock** the photo, for example for a student whose course includes one. You need
    [one endpoint](/integrate/web/your-backend/) on your server, the `data-unlock-url` above.
  - **The user pays Snap4ID** in the window. You need no endpoint: leave out `data-unlock-url`.

  Compare them in [payments](/integrate/web/payments/).
- `https` on your live site. A page opened from a file does not work.

## From your own JavaScript

Open the window from your code to pass a CSRF token or react to events:

```js
document.querySelector('#order-photo').addEventListener('click', () => {
  window.Snap4ID.open({
    partnerId: 'your-partner-id',
    unlockUrl: '/api/photo/unlock',
    unlockHeaders: () => ({ 'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content }),
    onCompleted: ({ orderCode }) => console.log('photo ready', orderCode),
  });
});
```

The script loads with `async`, so call `Snap4ID` from a click handler or from the script's `onload`.

## With npm or React

```sh
npm install @snap4id-sdk/web-embed
```

```ts
import { open } from '@snap4id-sdk/web-embed';

open({ partnerId: 'your-partner-id', unlockUrl: '/api/photo/unlock' });
```

```tsx
import { Snap4ID } from '@snap4id-sdk/web-embed/react';

export function OrderPhoto() {
  return <Snap4ID partnerId="your-partner-id" unlockUrl="/api/photo/unlock" />;
}
```

All attributes, options, events and errors: [the web script](/integrate/web/reference/).

:::tip[Next step]
[Ways to show it](/integrate/web/ways-to-show/): in our window, inside your page, or in a window of your own.
:::
