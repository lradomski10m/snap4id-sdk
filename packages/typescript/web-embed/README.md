# @snap4id-sdk/web-embed

ID-photo capture inside your web page. Your visitors take the photo without leaving your site, in a window over the page
or inline. The package never decides that a photo is paid for: that is your backend's signed unlock, or a payment to
Snap4ID.

**Docs:** [add Snap4ID to your website](../../../docs/src/content/docs/integrate/web/index.md),
[a demo to try](../../../docs/src/content/docs/try-it.md) on your computer,
[ways to show it](../../../docs/src/content/docs/integrate/web/ways-to-show.md), the
[unlock endpoint](../../../docs/src/content/docs/integrate/web/your-backend.md) and all
[options and events](../../../docs/src/content/docs/integrate/web/reference.md). You need a partner id, and your site
on the list of allowed sites.

## Script tag

```html
<script src="https://snap4.id/web-embed/v1.js" async></script>

<div data-snap4id="your-partner-id" data-unlock-url="/api/photo/unlock"></div>
```

The `<div>` gets a **Take ID photo** button. From your own code: `window.Snap4ID.open(options)` or
`window.Snap4ID.mount(element, options)`.

## npm

```sh
npm install @snap4id-sdk/web-embed
```

```ts
import { open } from '@snap4id-sdk/web-embed';

open({ partnerId: 'your-partner-id', unlockUrl: '/api/photo/unlock' });
```

## React

```tsx
import { Snap4ID } from '@snap4id-sdk/web-embed/react';

export function OrderPhoto() {
  return <Snap4ID partnerId="your-partner-id" unlockUrl="/api/photo/unlock" />;
}
```

A button that opens the window; `display="inline"` renders Snap4ID inside the page. It takes all the options of `open`,
plus `display`, `label`, `className` and `style`. No runtime dependencies; React is an optional peer.

## Develop

From this folder:

- `npm test` (Vitest, includes a build), `npm run typecheck`, `npm run lint` (also refuses HTML strings, storage and
  inline styles in `src/`).
- `npm run test:browser` (Playwright, Chromium and WebKit; once: `npx playwright install chromium webkit`).
- `npm run build` writes `dist/` and fails when `v1.js` is over 12 kB gzip, the React entry over 1.5 kB, a file from
  outside this package and `embed-protocol` is bundled, another host is named, or the types need Zod.
