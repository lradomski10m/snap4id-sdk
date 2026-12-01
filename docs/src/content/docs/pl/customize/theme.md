---
title: Dopasowanie do marki
description: Zmiana wyglądu osadzonej strony tokenami motywu - kolory, czcionka i zaokrąglenie narożników - dla aplikacji lub pojedynczego procesu.
documents: [app-embed, embed-protocol]
sourceHash: '1245509983f6'
sidebar:
  label: Motyw
  order: 1
---

Strona startuje z motywem z konfiguracji partnera (ustawianym przez Snap4ID przy wdrożeniu). Aplikacja może go
dostosować w ramach sesji; wartości trafiają w `hello` hosta (`theme`) i mają charakter wyłącznie wizualny: błędna
wartość jest pomijana, nigdy nie psuje sesji.

```tsx
// React Native: per app (client config) and per flow (prop); the flow wins per key.
createSnap4IdClient({
  // …
  theme: { 'color.accent.primary': '#a855f7', 'color.cta.primary': '#a855f7' },
});

<Snap4IdFlow client={snap4id} theme={{ 'radius.scale': '0.5' }} … />;
```

Host natywny: ten sam obiekt umieszcza w treści `hello` jako `theme`. Pierwszeństwo dla każdego klucza: właściwość
procesu → konfiguracja klienta → konfiguracja partnera → domyślne Snap4ID. Motyw jest odczytywany przy otwarciu procesu.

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
konfiguracji). Jeśli klucze aplikacji są poprawne osobno, ale razem z motywem z konfiguracji łamią parę kontrastu,
strona zachowuje motyw z konfiguracji.

:::tip[Następny krok]
[Zmiana tekstów](/pl/customize/texts/).
:::
