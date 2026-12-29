---
title: Match your brand
description: Change the look of the Snap4ID page with theme tokens - colours, font and corner radius - in your app or on your website.
documents: [app-embed, embed-protocol, web-embed]
sidebar:
  label: Look
---

The page starts with the theme in your settings at Snap4ID, set at onboarding. If that is enough, you have nothing to
do. To adjust it from your code, pass **theme tokens**. They change only the look: a wrong value is ignored and never
breaks the page.

**In a React Native app**, for the whole app or for one opening of the page (which wins, key by key):

```tsx
createSnap4IdClient({
  // …
  theme: { 'color.accent.primary': '#a855f7', 'color.cta.primary': '#a855f7' },
});

<Snap4IdFlow client={snap4id} theme={{ 'radius.scale': '0.5' }} … />;
```

**In any native app**, put the same object in your `hello` message as `theme`.

**On a website**, with the `theme` option:

```js
Snap4ID.open({
  partnerId: 'your-partner-id',
  theme: { 'color.accent.primary': '#a855f7', 'color.cta.primary': '#a855f7' },
});
```

It works the same with `mount` and as a prop of the React `<Snap4ID>`. There is no HTML attribute for it.

Your code's values win over your settings, and those over Snap4ID's defaults. The theme is read when the page opens.

## Tokens

| Token | Default | Format |
| --- | --- | --- |
| `base` | `dark` | only `dark` (the page is dark-themed) |
| `color.accent.primary` | `#3b82f6` | `#rrggbb` (also drives the pressed and soft accent unless set) |
| `color.accent.soft` | `#60a5fa` | `#rrggbb` |
| `color.text.onAccent` | `#ffffff` | `#rrggbb` |
| `color.cta.primary` | `#ffffff` | `#rrggbb` (main buttons) |
| `color.cta.onPrimary` | `#0f172a` | `#rrggbb` |
| `color.bg.primary` | `#020617` | `#rrggbb` (page background) |
| `color.bg.secondary` | `#1e293b` | `#rrggbb` |
| `color.bg.surface` | `#1e293b` | `#rrggbb` (also drives controls unless set) |
| `color.bg.card` | `#0f172a` | `#rrggbb` |
| `color.text.primary` | `#f8fafc` | `#rrggbb` |
| `color.text.secondary` | `#e2e8f0` | `#rrggbb` |
| `color.text.muted` | `#94a3b8` | `#rrggbb` |
| `color.border.primary` | `#334155` | `#rrggbb` |
| `font.sans` | `google-sans` | `google-sans` or `system` |
| `radius.scale` | `1` | `0` to `2`, up to two decimals |

## Validation

At most 32 keys; backgrounds must stay dark and text light; text pairs need a contrast of at least 4.5:1, accents and
controls 3:1. Unknown keys are dropped; an invalid theme is ignored as a whole (the theme from your settings stays). The
same happens when your keys are fine on their own, but break a contrast pair together with the theme from your settings.

:::tip[Next step]
[Replace texts](/customize/texts/).
:::
