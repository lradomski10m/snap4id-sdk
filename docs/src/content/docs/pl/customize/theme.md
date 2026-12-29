---
title: Dopasowanie do marki
description: Zmiana wyglądu strony Snap4ID tokenami motywu - kolory, czcionka i zaokrąglenie narożników - w aplikacji lub serwisie internetowym.
documents: [app-embed, embed-protocol, web-embed]
sourceHash: '50a1e2c038cf'
sidebar:
  label: Wygląd
---

Strona zaczyna od motywu z Państwa ustawień w Snap4ID, ustalonego przy wdrożeniu. Jeśli to wystarcza, nic więcej nie
trzeba robić. Aby dostosować wygląd z własnego kodu, należy przekazać **tokeny motywu**. Zmieniają tylko wygląd: błędna
wartość jest pomijana i nigdy nie psuje strony.

**W aplikacji React Native**, dla całej aplikacji albo dla jednego otwarcia strony (które ma pierwszeństwo, klucz po
kluczu):

```tsx
createSnap4IdClient({
  // …
  theme: { 'color.accent.primary': '#a855f7', 'color.cta.primary': '#a855f7' },
});

<Snap4IdFlow client={snap4id} theme={{ 'radius.scale': '0.5' }} … />;
```

**W dowolnej aplikacji natywnej** ten sam obiekt należy umieścić w wiadomości `hello` jako `theme`.

**W serwisie internetowym**, opcją `theme`:

```js
Snap4ID.open({
  partnerId: 'your-partner-id',
  theme: { 'color.accent.primary': '#a855f7', 'color.cta.primary': '#a855f7' },
});
```

Tak samo działa to z `mount` i jako właściwość komponentu React `<Snap4ID>`. Atrybutu HTML do tego nie ma.

Wartości z kodu mają pierwszeństwo przed ustawieniami, a te przed wartościami domyślnymi Snap4ID. Motyw jest odczytywany
przy otwarciu strony.

## Tokeny

| Token | Domyślnie | Format |
| --- | --- | --- |
| `base` | `dark` | tylko `dark` (strona ma ciemny motyw) |
| `color.accent.primary` | `#3b82f6` | `#rrggbb` (wyznacza też akcent wciśnięty i łagodny, jeśli nie ustawiono) |
| `color.accent.soft` | `#60a5fa` | `#rrggbb` |
| `color.text.onAccent` | `#ffffff` | `#rrggbb` |
| `color.cta.primary` | `#ffffff` | `#rrggbb` (główne przyciski) |
| `color.cta.onPrimary` | `#0f172a` | `#rrggbb` |
| `color.bg.primary` | `#020617` | `#rrggbb` (tło strony) |
| `color.bg.secondary` | `#1e293b` | `#rrggbb` |
| `color.bg.surface` | `#1e293b` | `#rrggbb` (wyznacza też kontrolki, jeśli nie ustawiono) |
| `color.bg.card` | `#0f172a` | `#rrggbb` |
| `color.text.primary` | `#f8fafc` | `#rrggbb` |
| `color.text.secondary` | `#e2e8f0` | `#rrggbb` |
| `color.text.muted` | `#94a3b8` | `#rrggbb` |
| `color.border.primary` | `#334155` | `#rrggbb` |
| `font.sans` | `google-sans` | `google-sans` lub `system` |
| `radius.scale` | `1` | od `0` do `2`, do dwóch miejsc po przecinku |

## Walidacja

Najwyżej 32 klucze; tła muszą pozostać ciemne, a tekst jasny; pary tekstowe wymagają kontrastu co najmniej 4,5:1,
akcenty i kontrolki 3:1. Nieznane klucze są pomijane; nieprawidłowy motyw jest ignorowany w całości (zostaje motyw z
ustawień). Tak samo jest, gdy klucze są poprawne osobno, ale razem z motywem z ustawień łamią parę kontrastu.

:::tip[Następny krok]
[Zmiana tekstów](/pl/customize/texts/).
:::
