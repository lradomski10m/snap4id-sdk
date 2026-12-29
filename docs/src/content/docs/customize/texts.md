---
title: Replace texts
description: Use your own wording for a short list of the page's texts, per language - the order button, the Back button, titles and the last screen.
documents: [app-embed, embed-protocol, web-embed]
sidebar:
  label: Texts
---

A few texts of the page can carry your wording, for each language. Pass them as `copy`: text id → `{ locale: text }`.

**In a React Native app**, for the whole app or for one opening of the page (which wins, id by id):

```tsx
createSnap4IdClient({
  // …
  copy: { 'payment.order': { pl: 'Kup w aplikacji', 'en-us': 'Buy in the app' } },
});

<Snap4IdFlow client={snap4id} copy={{ backToApp: { pl: 'Wróć do kursu' } }} … />;
```

**In any native app**, put the same object in your `hello` message as `copy`.

**On a website**, with the `copy` option (the same with `mount`, and as a prop in React):

```js
Snap4ID.open({
  partnerId: 'your-partner-id',
  copy: { 'payment.order': { pl: 'Pobierz zdjęcie', 'en-us': 'Get the photo' } },
});
```

The button on **your** page is a different text: the `data-label` attribute, or the `label` prop in React.

## Copy ids

| Id | Max characters | Where | Shows |
| --- | --- | --- | --- |
| `payment.order` | 40 | the order button | everywhere |
| `backToApp` | 40 | the back button at the end (default "Back" / "Wróć") | everywhere |
| `returning.title`, `returning.message` | 80, 240 | the last screen when the [done screen](/customize/done-screen/) is `none` | everywhere |
| `unavailable.title`, `unavailable.message` | 80, 240 | shown when your settings are not available | everywhere |
| `capture.title` | 60 | title of the photo step, for your app's header | apps |
| `done.title` | 60 | title of the last step, for your app's header | apps |

## Rules

Values are plain text, one line, rendered as text (no HTML, Markdown or placeholders), at most 16 locales per id,
lowercase locale keys (`pl`, `en-us`). The page uses the value of its session locale (exact, then the language
alone), else its own text, never another language. Invalid entries are dropped one by one.

Not overridable: error and purchase-state texts (support relies on them), the screen for a page opened on its own and the document's
title on the capture card.

:::tip[Next step]
[The done screen](/customize/done-screen/).
:::
