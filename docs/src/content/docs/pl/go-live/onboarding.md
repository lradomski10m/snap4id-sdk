---
title: Uzyskanie identyfikatora partnera
description: Co przekazać Snap4ID przed uruchomieniem i co Państwo otrzymają.
documents: [app-embed, partner-api, web-embed]
sourceHash: 'eb5a5f36aa8b'
sidebar:
  label: Identyfikator partnera
prev: false
---

Aplikacja lub serwis działa na `https://snap4.id` z **identyfikatorem partnera** od Snap4ID. Aby go uzyskać, proszę
napisać na adres **service@snap4.id**. Wdrożenie zaczyna się od umowy partnerskiej.

## Co Państwo przekazują

Zawsze:

- Potrzebne dokumenty i języki.
- Kolory, jeśli strona ma mieć [Państwa wygląd](/pl/customize/theme/).
- Opcjonalnie: adres URL webhooka dla [`job.paid`](/pl/set-up-payments/webhooks/).

Dla **aplikacji mobilnej**:

- Identyfikator pakietu iOS (bundle id) i / lub nazwę pakietu Androida.
- Identyfikatory produktów: jeden **konsumpcyjny** produkt zakupu w aplikacji na cenę, w każdym sklepie.
- [Kto sprawdza zakupy](/pl/choose-your-setup/). Sprawdza Snap4ID: dodatkowo publiczny klucz licencyjny Google Play i
  akceptowane środowiska ([szczegóły](/pl/set-up-payments/snap4id-checks/#co-przekazać-snap4id)). Sprawdzają
  Państwo: **publiczny** klucz Ed25519 ([nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/),
  [własny backend](/pl/set-up-payments/your-backend/)).

Dla **serwisu internetowego**:

- Dokładny adres każdego serwisu, który będzie pokazywał Snap4ID, np. `https://portal.example.com`
  ([dozwolone adresy](/pl/integrate/web/security/#dozwolone-adresy)).
- [Kto płaci](/pl/integrate/web/payments/): odblokowują Państwo czy użytkownik płaci Snap4ID.
- **Publiczny** klucz Ed25519 ([jak go utworzyć](/pl/backend/#państwa-klucze)): potrzebny, gdy odblokowują Państwo, oraz
  aby pobierać pliki na serwer.

Proszę przekazywać tylko publiczne identyfikatory: nigdy klucza prywatnego, sekretu sklepu ani pliku konta usługi.

## Co Państwo otrzymują

- **Identyfikator partnera**: `partnerId` w aplikacji, `data-snap4id` w serwisie internetowym.
- Ustawienia w Snap4ID: język, dokument, domyślny motyw, ekran końcowy; kto sprawdza zakupy (aplikacja);
  dozwolone adresy i kto płaci (serwis).
- **Identyfikator klucza** (key id) dla klucza publicznego, jeśli został przesłany.
- Na życzenie, do testów: okno sandbox dla sklepów do uzgodnionej daty (aplikacja) albo nierozliczane
  odblokowania `sandbox` (serwis).

:::tip[Następny krok]
Testy i uruchomienie: [aplikacja mobilna](/pl/go-live/checklist/), [serwis internetowy](/pl/integrate/web/launch/).
:::
