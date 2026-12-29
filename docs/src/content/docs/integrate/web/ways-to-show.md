---
title: Ways to show it on your website
description: Show Snap4ID in our window, inside your page, or in a window of your own - when to take which, the size, and code to copy.
documents: [web-embed]
sidebar:
  label: Ways to show it
---

| | Our window | Inside your page | Your own window |
| --- | --- | --- | --- |
| **Looks like** | a window over your page | a part of your page | your dialog, with your header and close button |
| **Take it when** | you want the least work | the photo is a step on its own page | your site has its own style of windows |
| **You do** | nothing more | give it room | open, close, size, focus |

The photo itself works the same in all three. You can [see them all](/try-it/#a-website) in the demo website.
Your colours and wording work in all three too: [look](/customize/theme/) and [texts](/customize/texts/).

## Our window

The default. The script looks after everything: the close button, the Esc key, the page behind, the size on a phone.

```html
<div data-snap4id="your-partner-id" data-unlock-url="/api/photo/unlock"></div>
```

From JavaScript: `Snap4ID.open(options)`. In React: `<Snap4ID>`.

## Inside your page

Snap4ID shows right away inside your element, without a button:

```html
<div id="photo" data-snap4id="your-partner-id" data-unlock-url="/api/photo/unlock" data-display="inline"></div>
```

From JavaScript: `Snap4ID.mount(element, options)`. In React: `<Snap4ID display="inline">`.

### Size

The iframe is as wide as your element and 720 px high. It never grows with its content. Change the height with your
CSS, and keep it at **600 px or more**:

```css
#photo > iframe { height: 800px; }
```

CSS inside `@layer`, such as Tailwind v4 utilities, loses to the script's defaults. Write this rule outside any layer.

## Your own window

Put the inline display into your own dialog. The browser's `<dialog>` already keeps the focus inside, blocks the page
behind and closes on Esc.

```html
<button type="button" id="open-photo">Take ID photo</button>

<dialog id="photo-dialog" aria-labelledby="photo-title">
  <div class="dialog-header">
    <h2 id="photo-title">Your ID photo</h2>
    <button type="button" id="close-photo">Close</button>
  </div>
  <div id="photo"></div>
</dialog>
```

```js
const button = document.getElementById('open-photo');
const dialog = document.getElementById('photo-dialog');

// The unfinished photo. `destroy()` forgets it, so your page remembers it and opens it again.
let jobId;
let snap4id;

button.addEventListener('click', () => {
  if (!window.Snap4ID) return; // the script is still loading
  dialog.showModal(); // first, so that Snap4ID has its size from the start
  snap4id = window.Snap4ID.mount(document.getElementById('photo'), {
    partnerId: 'your-partner-id',
    unlockUrl: '/api/photo/unlock',
    ...(jobId && { jobId }),
    onJobCreated: (detail) => {
      jobId = detail.jobId;
    },
    onCompleted: () => {
      jobId = undefined;
    },
    // The user pressed "back" on the Snap4ID page.
    onClose: () => dialog.close(),
  });
});

document.getElementById('close-photo').addEventListener('click', () => dialog.close());

// However the dialog closed (its button, Esc, or the page): remove the iframe, which also stops the camera.
dialog.addEventListener('close', () => {
  snap4id?.destroy();
  snap4id = undefined;
  button.focus(); // Safari does not focus a button on click, so the dialog can't bring the focus back by itself
});
```

```css
/* The whole screen on a phone, a window on a computer. */
#photo-dialog[open] {
  display: flex;
  flex-direction: column;
  width: min(960px, 100%);
  max-width: none;
  height: min(900px, 100dvh);
  max-height: none;
  padding: 0;
  border: 0;
}
/* The page behind stays where it is. */
html:has(#photo-dialog[open]) { overflow: hidden; }

#photo { flex: 1; min-height: 0; }
#photo > iframe { height: 100%; min-height: 0; }
```

Good to know:

- **Call `destroy()` when your window closes.** Hiding the dialog is not enough: the camera would stay on. Without
  `destroy()`, the script also puts its own start button in the element when the user presses "back" in the page.
- **Keep the job id yourself**, as above, because `destroy()` forgets it. To continue also after a reload,
  [save it on your server](/integrate/web/your-backend/#save-whose-photo-it-is).
- **Esc closes your window only while the focus is in your part of it.** A key pressed inside the iframe stays there:
  your page never sees it, and inside your page or your own window the Snap4ID page does not close on it. That is why
  your window needs a visible close button.
- **On a phone, use the whole screen.** Our own window also makes room for the on-screen keyboard; in yours, the
  browser only scrolls to the field.

In React, render `<Snap4ID display="inline" jobId={jobId}>` in your dialog, and stop rendering it when the dialog
closes. The complete example, with the calls to a server, is
[`own-window.js`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-portal/public/own-window.js)
in the demo website.

:::tip[Next step]
[Payments](/integrate/web/payments/): you unlock the photo, or the user pays Snap4ID.
:::
