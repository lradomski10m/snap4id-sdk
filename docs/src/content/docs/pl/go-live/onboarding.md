---
title: Uzyskanie identyfikatora partnera
description: Co przekazać Snap4ID przed uruchomieniem i co Państwo otrzymają.
documents: [app-embed, partner-api]
sourceHash: '56b434e412b8'
sidebar:
  label: Identyfikator partnera
  order: 0
---

Aplikacja działa na `https://snap4.id` z **identyfikatorem partnera** od Snap4ID. Aby go uzyskać, proszę napisać na
adres **service@snap4.id**. Wdrożenie zaczyna się od umowy partnerskiej.

## Co Państwo przekazują

- Potrzebne dokumenty i języki.
- Identyfikator pakietu iOS (bundle id) i / lub nazwę pakietu Androida.
- Identyfikatory produktów: jeden **konsumpcyjny** produkt zakupu w aplikacji na cenę, w każdym sklepie.
- [Kto sprawdza zakupy](/pl/choose-your-setup/). Sprawdza Snap4ID: dodatkowo publiczny klucz licencyjny Google Play i
  akceptowane środowiska ([szczegóły](/pl/set-up-payments/snap4id-checks/#co-przekazać-snap4id)). Sprawdzają
  Państwo: **publiczny** klucz Ed25519 ([nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/),
  [własny backend](/pl/set-up-payments/your-backend/)).
- Opcjonalnie: adres URL webhooka dla `job.paid`.

Proszę przekazywać tylko publiczne identyfikatory: nigdy klucza prywatnego, sekretu sklepu ani pliku konta usługi.

## Co Państwo otrzymują

- **Identyfikator partnera**: `partnerId` klienta, część adresu strony `https://snap4.id/embed/{partnerId}`.
- Konfigurację partnera: język, dokument, domyślny motyw, ekran końcowy, kto sprawdza zakupy.
- Gdy sprawdzają Państwo: **identyfikator klucza** (key id) dla klucza publicznego.
- Na życzenie: okno sandbox do testów w sklepie, do uzgodnionej daty.

:::tip[Następny krok]
[Lista kontrolna uruchomienia](/pl/go-live/checklist/).
:::
