---
title: Ekran końcowy oraz Zapisz / Udostępnij
description: Wybór tego, co strona pokazuje po płatności - wszystkie pliki, tylko zdjęcie albo nic - oraz czy oferuje Zapisz i Udostępnij.
documents: [app-embed, embed-protocol]
sourceHash: 'ee2a2ddd2ae4'
sidebar:
  label: Ekran końcowy, Zapisz / Udostępnij
  order: 3
---

Po płatności strona zawsze wysyła do aplikacji **wszystkie** pliki (`job.completed`). Ekran końcowy decyduje tylko o
tym, co użytkownik zobaczy dalej.

| `doneScreen` | Użytkownik widzi | Następnie |
| --- | --- | --- |
| `all` | wszystkie pliki w karuzeli, Zapisz / Udostępnij przy każdym, „Wróć” | `close` po naciśnięciu „Wróć” |
| `photo` (domyślnie) | główne zdjęcie z Zapisz / Udostępnij, „Wróć” | `close` po „Wróć” |
| `none` | krótki stan „Powrót do aplikacji” | `close` zaraz po `job.completed`: pliki pokazuje Państwa interfejs |

Wartość domyślna pochodzi z konfiguracji partnera; aplikacja może ją nadpisać w sesji: React Native
`<Snap4IdFlow doneScreen="none">`, host natywny `hello.doneScreen`.

## Zapisz i Udostępnij

Przyciski Zapisz i Udostępnij pojawiają się tylko dla tego, co aplikacja przyzna w `hello.capabilities`; strona
wysyła wtedy `artifact.save` / `artifact.share` z `code` pliku, a resztę (biblioteka zdjęć, arkusz udostępniania)
wykonuje aplikacja.

- React Native: `<Snap4IdFlow capabilities={{ save: true, share: true }}>` (domyślnie oba, jeśli urządzenie je
  obsługuje); komponent zapisuje i udostępnia przez `client.files`.
- Host natywny: `capabilities: { save, share }` w `hello` (brak ⇒ oba wyłączone), a następnie obsługa obu wiadomości.

Zapis wymaga uprawnienia do dodawania do biblioteki zdjęć (iOS `NSPhotoLibraryAddUsageDescription`; opcja
`savePhotosPermission` pluginu konfiguracyjnego Expo).

:::tip[Następny krok]
[Testy](/pl/test/fake-store/) integracji.
:::
