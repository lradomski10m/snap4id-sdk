---
title: Ekran końcowy
description: Co strona pokazuje po zapłacie - wszystkie pliki, tylko zdjęcie albo nic - w aplikacji i w serwisie internetowym, oraz przyciski Zapisz i Udostępnij w aplikacji.
documents: [app-embed, embed-protocol, web-embed]
sourceHash: '7587e3eeca85'
sidebar:
  label: Ekran końcowy
---

Ekran końcowy to ostatni krok strony, po opłaceniu zdjęcia. Decyduje tylko o tym, co widzi użytkownik: Państwa kod
[zawsze dostaje wszystkie pliki](/pl/how-it-works/receiving-files/#co-dostaje-państwa-kod).

| Ekran końcowy | Użytkownik widzi |
| --- | --- |
| `all` | wszystkie pliki i przycisk „Wróć” |
| `photo` (domyślnie) | główne zdjęcie i przycisk „Wróć” |
| `none` | nic: strona zamyka się sama, a zdjęcie pokazują Państwo po swojemu |

To część Państwa ustawień w Snap4ID: wybór należy podać przy [nadaniu identyfikatora partnera](/pl/go-live/onboarding/).

## W aplikacji

Aplikacja może za każdym razem wybrać inny ekran końcowy: `<Snap4IdFlow doneScreen="none">` w React Native, a w dowolnej
aplikacji natywnej `doneScreen` w wiadomości `hello`.

### Zapisz i Udostępnij

Strona pokazuje przyciski Zapisz i Udostępnij tylko wtedy, gdy aplikacja na to pozwala. Naciśnięcie wysyła
`artifact.save` / `artifact.share` z polem `code` pliku, a resztę robi aplikacja: zapis w bibliotece zdjęć albo arkusz
udostępniania.

- **React Native:** `<Snap4IdFlow capabilities={{ save: true, share: true }}>` (domyślnie oba, jeśli urządzenie je
  obsługuje); komponent zapisuje i udostępnia przez `client.files`.
- **Dowolna aplikacja natywna:** `capabilities: { save, share }` w `hello` (brak ⇒ oba wyłączone), a potem obsługa obu
  wiadomości.

Zapis wymaga uprawnienia do dodawania zdjęć do biblioteki (iOS `NSPhotoLibraryAddUsageDescription`; w pluginie Expo
`savePhotosPermission`).

## W serwisie internetowym

Użytkownik pobiera pliki wprost na stronie. Ekran końcowy wynika wyłącznie z ustawień; skrypt nie ma do tego opcji.

Przy `none` najpierw przychodzi `onCompleted`, a potem strona się zamyka. Aby pokazać pliki, należy skopiować je
[na serwer](/pl/backend/): użytkownik niczego jeszcze nie pobrał.

:::tip[Następny krok]
[Państwa backend](/pl/backend/), jeśli pliki lub płatności mają trafiać na serwer. W przeciwnym razie
[identyfikator partnera](/pl/go-live/onboarding/).
:::
