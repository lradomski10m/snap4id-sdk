---
title: Snap4ID w Państwa serwisie internetowym
description: Jeden skrypt i jeden div dodają robienie zdjęć do dokumentów na Państwa stronie - w zwykłym HTML, z własnego JavaScriptu lub w React.
documents: [web-embed]
sourceHash: '21b7b2e0e07a'
sidebar:
  label: Szybki start
prev: false
---

Odwiedzający robią zdjęcie do dokumentu bez opuszczania Państwa serwisu. Wystarczy dodać jeden skrypt i jeden `<div>`:

```html
<script src="https://snap4.id/web-embed/v1.js" async></script>

<div data-snap4id="your-partner-id" data-unlock-url="/api/photo/unlock"></div>
```

Skrypt wstawia do `<div>` przycisk **Zrób zdjęcie do dokumentu** (na stronach z `<html lang="pl">`; na pozostałych
**Take ID photo**). Przycisk otwiera Snap4ID w oknie nad Państwa stroną.

## Co jest potrzebne

- **Identyfikator partnera** i Państwa adres na liście dozwolonych adresów. Jedno i drugie ustawia Snap4ID:
  [identyfikator partnera](/pl/go-live/onboarding/). Do tego czasu można
  [wypróbować demonstracyjny serwis](/pl/try-it/#serwis-internetowy).
- Decyzja: **kto płaci?**
  - **Odblokowują Państwo** zdjęcie, na przykład kursantowi, którego kurs je obejmuje. Potrzebny jest
    [jeden endpoint](/pl/integrate/web/your-backend/) na Państwa serwerze, czyli `data-unlock-url` powyżej.
  - **Użytkownik płaci Snap4ID** w oknie. Endpoint nie jest potrzebny: należy pominąć `data-unlock-url`.

  Porównanie: [płatności](/pl/integrate/web/payments/).
- `https` w działającym serwisie. Strona otwarta z pliku nie działa.

## Z własnego JavaScriptu

Okno można otworzyć z własnego kodu, aby przekazać token CSRF lub reagować na zdarzenia:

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

Skrypt ładuje się z `async`, więc `Snap4ID` należy wywoływać z obsługi kliknięcia albo z `onload` skryptu.

## Przez npm lub React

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

Wszystkie atrybuty, opcje, zdarzenia i błędy: [skrypt dla serwisów](/pl/integrate/web/reference/).

:::tip[Następny krok]
[Sposoby pokazania](/pl/integrate/web/ways-to-show/): w naszym oknie, w treści strony albo we własnym oknie.
:::
