---
title: Sposoby pokazania w serwisie internetowym
description: Snap4ID w naszym oknie, w treści strony albo w Państwa własnym oknie - kiedy który sposób wybrać, rozmiar i kod do skopiowania.
documents: [web-embed]
sourceHash: '9549960d904f'
sidebar:
  label: Sposoby pokazania
---

| | Nasze okno | W treści strony | Własne okno |
| --- | --- | --- | --- |
| **Jak wygląda** | okno nad Państwa stroną | część Państwa strony | Państwa okno dialogowe, z własnym nagłówkiem i przyciskiem zamknięcia |
| **Kiedy wybrać** | ma być jak najmniej pracy | zdjęcie to osobny krok na własnej stronie | serwis ma własny styl okien |
| **Po Państwa stronie** | nic więcej | zapewnienie miejsca | otwieranie, zamykanie, rozmiar, fokus |

Samo robienie zdjęcia działa we wszystkich trzech tak samo. Można je
[zobaczyć](/pl/try-it/#serwis-internetowy) w demonstracyjnym serwisie. Tak samo
działają też Państwa kolory i sformułowania: [wygląd](/pl/customize/theme/) i [teksty](/pl/customize/texts/).

## Nasze okno

Sposób domyślny. Skrypt dba o wszystko: przycisk zamknięcia, klawisz Esc, stronę w tle i rozmiar na telefonie.

```html
<div data-snap4id="your-partner-id" data-unlock-url="/api/photo/unlock"></div>
```

Z JavaScriptu: `Snap4ID.open(options)`. W React: `<Snap4ID>`.

## W treści strony

Snap4ID pokazuje się od razu wewnątrz elementu, bez przycisku:

```html
<div id="photo" data-snap4id="your-partner-id" data-unlock-url="/api/photo/unlock" data-display="inline"></div>
```

Z JavaScriptu: `Snap4ID.mount(element, options)`. W React: `<Snap4ID display="inline">`.

### Rozmiar

Ramka (iframe) ma szerokość Państwa elementu i 720 px wysokości. Nigdy nie rośnie razem z zawartością. Wysokość można
zmienić w CSS; powinna wynosić **co najmniej 600 px**:

```css
#photo > iframe { height: 800px; }
```

CSS wewnątrz `@layer`, np. klasy Tailwind v4, przegrywa z domyślnymi stylami skryptu. Tę regułę należy napisać poza
warstwami.

## Własne okno

Wystarczy umieścić Snap4ID w trybie inline we własnym oknie dialogowym. Element `<dialog>` w przeglądarce sam utrzymuje
fokus wewnątrz okna, blokuje stronę w tle i zamyka się klawiszem Esc.

```html
<button type="button" id="open-photo">Zrób zdjęcie do dokumentu</button>

<dialog id="photo-dialog" aria-labelledby="photo-title">
  <div class="dialog-header">
    <h2 id="photo-title">Zdjęcie do dokumentu</h2>
    <button type="button" id="close-photo">Zamknij</button>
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

Warto wiedzieć:

- **Przy zamykaniu okna należy wywołać `destroy()`.** Samo ukrycie okna nie wystarczy: aparat pozostałby włączony. Bez
  `destroy()` skrypt wstawi też do elementu własny przycisk, gdy użytkownik naciśnie „wstecz” na stronie Snap4ID.
- **Identyfikator zlecenia trzeba pamiętać samodzielnie**, jak powyżej, bo `destroy()` go zapomina. Aby kontynuować
  także po przeładowaniu, należy [zapisać go na serwerze](/pl/integrate/web/your-backend/#zapisanie-czyje-to-zdjęcie).
- **Esc zamyka okno tylko wtedy, gdy fokus jest w Państwa części okna.** Klawisz naciśnięty wewnątrz ramki tam zostaje:
  Państwa strona go nie widzi, a strona Snap4ID w treści strony lub we własnym oknie na niego nie reaguje. Dlatego okno
  musi mieć widoczny przycisk zamknięcia.
- **Na telefonie okno powinno zajmować cały ekran.** Nasze okno robi też miejsce na klawiaturę ekranową; we własnym
  przeglądarka tylko przewija do pola.

W React należy renderować `<Snap4ID display="inline" jobId={jobId}>` we własnym oknie i przestać go renderować, gdy okno
się zamknie. Pełny przykład, razem z wywołaniami serwera, to
[`own-window.js`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-portal/public/own-window.js)
w demonstracyjnym serwisie.

:::tip[Następny krok]
[Płatności](/pl/integrate/web/payments/): odblokowują Państwo zdjęcie albo użytkownik płaci Snap4ID.
:::
