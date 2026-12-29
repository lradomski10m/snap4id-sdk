---
title: Uruchomienie aplikacji i przegląd w sklepie
description: Lista kontrolna dla aplikacji mobilnej, od pierwszej rozmowy ze Snap4ID do wydania w sklepach, po kolei.
documents: [app-embed, embed-protocol, partner-api]
sourceHash: 'ccd7684d4bf7'
sidebar:
  label: Lista kontrolna i przegląd w sklepie
next: false
---

Dla aplikacji mobilnych, po kolei.

## Wdrożenie ze Snap4ID

Jak zacząć, co przekazać i co Państwo otrzymają: [identyfikator partnera](/pl/go-live/onboarding/).

| # | Państwo | Snap4ID |
| --- | --- | --- |
| 1 | Podpisanie umowy partnerskiej; wskazanie potrzebnych dokumentów i języków | tworzy **identyfikator partnera** i konfigurację partnera (język, dokument, domyślny motyw, ekran końcowy) |
| 2 | Wybór, [kto sprawdza zakupy](/pl/choose-your-setup/) | zapisuje go w konfiguracji |
| 3 | Utworzenie jednego produktu **konsumpcyjnego** na cenę w każdym sklepie | |
| 4 | Sprawdza Snap4ID: przekazanie [danych sklepu](/pl/set-up-payments/snap4id-checks/#co-przekazać-snap4id). Sprawdzają Państwo: przekazanie **publicznego** klucza Ed25519 i identyfikatorów produktów | konfiguruje je; zwraca identyfikator klucza (backend) |
| 5 | Opcjonalnie: adres webhooka dla `job.paid` | włącza dostarczanie na ten adres |
| 6 | Prośba o okno sandbox na testy | otwiera je do uzgodnionej daty |

## Konfiguracja natywna

| # | Element | Dlaczego |
| --- | --- | --- |
| 7 | Opisy uprawnień do aparatu, biblioteki zdjęć i dodawania do Zdjęć (po polsku dla polskiej aplikacji). React Native: opcje pluginu `cameraPermission`, `photosPermission`, `savePhotosPermission`; uprawnienie `CAMERA` na Androidzie | kroki zdjęcia i zapisu |
| 8 | Funkcja zakupów w aplikacji; identyfikator produktu każdego sklepu przekazany Snap4ID przy wdrożeniu (aplikacja żadnego nie konfiguruje; własny kod sklepu implementuje `getPrice`) | strona wskazuje produkt i pokazuje jego zlokalizowaną cenę ze sklepu (np. `19,99 zł`) |
| 9 | Brak sieci deweloperskiej w buildach produkcyjnych (zwykły HTTP, zdalne debugowanie WebView) | buildy produkcyjne ładują wyłącznie `https://snap4.id` |
| 10 | Brak testowego sklepu w kodzie produkcyjnym (`@snap4id-sdk/app-embed/testing`, `platform: 'test'`) | produkcja i tak odrzuca potwierdzenia testowe |

## Zachowanie aplikacji

| # | Element | Dlaczego |
| --- | --- | --- |
| 11 | Jeden host na proces aplikacji (na zalogowanego użytkownika); odzyskiwanie przy każdym uruchomieniu (`client.start()` + `<Snap4IdResume>`) | opłacone zdjęcie przetrwa przerwanie aplikacji |
| 12 | Proces na pełnym ekranie; tytuł z tytułów kroków strony, zamknięcie po `close` | strona nie ma własnej ramki; gest wstecz na Androidzie najpierw cofa stronę |
| 13 | Zgoda na analitykę z rzeczywistego wyboru użytkownika, aktualizowana przy zmianie | analityka działa tylko przy `statistics: true` |
| 14 | Brak własnych iframe’ów wokół strony | sprawdzenie originu widzi tylko ramkę główną |
| 15 | Zakupy kończone dopiero po odblokowaniu; RevenueCat i podobne w trybie obserwatora | zakup zakończony za wcześnie przepada przy przerwaniu aplikacji |
| 16 | Kto sprawdza zakupy: aplikacja zgodna z konfiguracją | inaczej `trust_mode_mismatch` |
| 17 | Dostarczanie plików idempotentne według `jobId`; pliki skopiowane ([odbiór plików](/pl/how-it-works/receiving-files/)) | dostarczane co najmniej raz; linki wygasają po **30 dniach** |
| 18 | Proces zwrotu dla każdego `duplicate_purchase` / `already_paid` | zlecenie opłacono już inną transakcją |
| 19 | Backend: klucz w menedżerze sekretów; webhook weryfikowany na surowej treści, deduplikowany po `event_id` | zob. [webhooki](/pl/set-up-payments/webhooks/) |
| 20 | Logi mostka poza trwałą pamięcią w buildach produkcyjnych | są zanonimizowane, ale to nadal dane użytkownika |

## Przegląd w sklepie

- App Review kupuje z potwierdzeniami sandbox na produkcji: okno sandbox powinno być otwarte do chwili krótko po
  spodziewanym zatwierdzeniu, a potem wygasnąć.
- Państwa regulamin i polityka prywatności obejmują Snap4ID: [prywatność i zgody](/pl/how-it-works/privacy-and-consent/).

:::tip[Następny krok]
[Kto za co odpowiada po uruchomieniu](/pl/go-live/responsibilities/).
:::
