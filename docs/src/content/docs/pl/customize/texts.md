---
title: Zmiana tekstów
description: Własne sformułowania dla krótkiej listy tekstów strony, dla każdego języka - przycisk zamówienia, przycisk „Wróć”, tytuły i ostatni ekran.
documents: [app-embed, embed-protocol, web-embed]
sourceHash: '229231610624'
sidebar:
  label: Teksty
---

Kilka tekstów strony może mieć Państwa brzmienie, dla każdego języka osobno. Przekazuje się je jako `copy`:
identyfikator tekstu → `{ locale: tekst }`.

**W aplikacji React Native**, dla całej aplikacji albo dla jednego otwarcia strony (które ma pierwszeństwo, tekst po
tekście):

```tsx
createSnap4IdClient({
  // …
  copy: { 'payment.order': { pl: 'Kup w aplikacji', 'en-us': 'Buy in the app' } },
});

<Snap4IdFlow client={snap4id} copy={{ backToApp: { pl: 'Wróć do kursu' } }} … />;
```

**W dowolnej aplikacji natywnej** ten sam obiekt należy umieścić w wiadomości `hello` jako `copy`.

**W serwisie internetowym**, opcją `copy` (tak samo z `mount` i jako właściwość w React):

```js
Snap4ID.open({
  partnerId: 'your-partner-id',
  copy: { 'payment.order': { pl: 'Pobierz zdjęcie', 'en-us': 'Get the photo' } },
});
```

Przycisk na **Państwa** stronie to inny tekst: atrybut `data-label`, a w React właściwość `label`.

## Identyfikatory tekstów

| Identyfikator | Maks. znaków | Gdzie | Widoczny |
| --- | --- | --- | --- |
| `payment.order` | 40 | przycisk zamówienia | wszędzie |
| `backToApp` | 40 | przycisk powrotu na końcu (domyślnie „Wróć” / „Back”) | wszędzie |
| `returning.title`, `returning.message` | 80, 240 | ostatni ekran, gdy [ekran końcowy](/pl/customize/done-screen/) to `none` | wszędzie |
| `unavailable.title`, `unavailable.message` | 80, 240 | gdy Państwa ustawienia są niedostępne | wszędzie |
| `capture.title` | 60 | tytuł kroku ze zdjęciem, do nagłówka aplikacji | w aplikacjach |
| `done.title` | 60 | tytuł ostatniego kroku, do nagłówka aplikacji | w aplikacjach |

## Zasady

Wartości to zwykły tekst w jednej linii, wyświetlany jako tekst (bez HTML, Markdown i symboli zastępczych), najwyżej
16 języków na identyfikator, klucze języków małymi literami (`pl`, `en-us`). Strona używa wartości dla języka sesji
(dokładnie, potem samego języka), w przeciwnym razie własnego tekstu, nigdy innego języka. Nieprawidłowe wpisy są
pomijane pojedynczo.

Nie można nadpisać: tekstów błędów i stanów zakupu (polega na nich wsparcie), ekranu strony otwartej samodzielnie oraz tytułu
dokumentu na karcie zdjęcia.

:::tip[Następny krok]
[Ekran końcowy](/pl/customize/done-screen/).
:::
