---
title: Zmiana tekstów
description: Nadpisanie krótkiej listy tekstów strony dla każdego języka - tytuły, przycisk zamówienia, przycisk „Wróć” i ekran powrotu.
documents: [app-embed, embed-protocol]
sourceHash: '88871a7069a2'
sidebar:
  label: Teksty
  order: 2
---

Kilka tekstów może zawierać Państwa sformułowania, dla każdego języka osobno. Trafiają w `hello` hosta (`copy`:
identyfikator tekstu → `{ locale: tekst }`).

```tsx
// React Native: per app and per flow; the flow wins per id.
createSnap4IdClient({
  // …
  copy: { 'payment.order': { pl: 'Kup w aplikacji', 'en-us': 'Buy in the app' } },
});

<Snap4IdFlow client={snap4id} copy={{ backToApp: { pl: 'Wróć do kursu' } }} … />;
```

## Identyfikatory tekstów

| Identyfikator | Maks. znaków | Gdzie |
| --- | --- | --- |
| `capture.title` | 60 | tytuł kroku `capture` (przekazywany do nagłówka) |
| `done.title` | 60 | tytuł kroku `done` |
| `payment.order` | 40 | przycisk otwierający zakup w sklepie |
| `backToApp` | 40 | przycisk powrotu na ekranie końcowym (domyślnie „Wróć” / „Back”) |
| `returning.title`, `returning.message` | 80, 240 | ekran powrotu (ekran końcowy `none`) |
| `unavailable.title`, `unavailable.message` | 80, 240 | widoczne, gdy konfiguracja partnera jest niedostępna |

## Zasady

Wartości to zwykły tekst w jednej linii, wyświetlany jako tekst (bez HTML, Markdown i symboli zastępczych), najwyżej
16 języków na identyfikator, klucze języków małymi literami (`pl`, `en-us`). Strona używa wartości dla języka sesji
(dokładnie, potem samego języka), w przeciwnym razie własnego tekstu, nigdy innego języka. Nieprawidłowe wpisy są
pomijane pojedynczo (komponent ostrzega w buildach deweloperskich).

Nie można nadpisać: tekstów błędów i stanów zakupu (polega na nich wsparcie), ekranu braku mostka oraz tytułu
dokumentu na karcie zdjęcia.

:::tip[Następny krok]
[Ekran końcowy oraz Zapisz / Udostępnij](/pl/customize/done-screen/).
:::
