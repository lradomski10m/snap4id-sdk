---
title: Rozwiązywanie problemów
description: Typowe przyczyny zawieszonego procesu, zakupu, który się nie odblokowuje, i brakujących plików, oraz co wysłać wsparciu.
documents: [app-embed, embed-protocol]
sourceHash: 'ced1064b2e77'
sidebar:
  order: 1
---

Każdy kod wraz ze znaczeniem i rozwiązaniem opisano w [kodach błędów](/pl/reference/errors/). Ta strona jest
uporządkowana według objawów.

## Proces stoi na wskaźniku ładowania

- **„Otwórz w aplikacji” / brak mostka**: strona nie znalazła mostka hosta. Otwarto ją poza hostem, shim nie został
  wstrzyknięty (React Native: przebudować po instalacji pakietu; Expo Go nie jest obsługiwane) albo host natywny
  wysyła do niewłaściwej nazwy obsługi wiadomości.
- **`handshake_timeout`**: host nie odpowiedział na `hello`. Hosty natywne: sprawdzić, czy wiadomości strony docierają
  do kodu i czy odpowiedź ma `replyTo` = `id` wiadomości `hello` strony.
- **`embed_unavailable`**: zły identyfikator partnera albo osadzanie nie jest jeszcze dla niego włączone.
- **`origin_rejected`** (komponent): adres spoza polityki originów; w buildach produkcyjnych nie ustawiać `origin`.

## Zakup się nie odblokowuje

| Objaw | Prawdopodobna przyczyna |
| --- | --- |
| `unlock_rejected` / `binding_mismatch` | zakup nie jest powiązany z `paymentRef` strony (App Store `appAccountToken`, Play `obfuscatedProfileId`) |
| `unknown_product` | identyfikatora produktu nie ma w konfiguracji partnera (nowe produkty zgłaszać Snap4ID; wycofane zachować 30 dni) |
| `environment_not_allowed` | zakup sandbox na produkcji bez okna sandbox albo potwierdzenie z Xcode / testowe na produkcji |
| `invalid_receipt` | zła aplikacja (bundle id / nazwa pakietu), zły klucz licencyjny Play albo cofnięty zakup |
| `trust_mode_mismatch` | aplikacja sprawdza zakupy we własnym backendzie (`onVerifyPurchase`), a konfiguracja przewiduje sprawdzanie przez Snap4ID lub Państwa serwer weryfikatora, lub odwrotnie |
| backend: nic się nie dzieje | `onVerifyPurchase` nigdy się nie kończy (limit 15 s ⇒ `backend: timeout`) albo backend dostaje `401 unauthorized` (identyfikator klucza, klucz, zegar) |
| zakup skonsumowany, a zlecenie nieopłacone | coś zakończyło zakup przed odblokowaniem (automatyczne kończenie w RevenueCat); użyć trybu obserwatora |

## Brakujące pliki

- `artifacts_unavailable`: pliki nie były gotowe 30 s po płatności; strona czeka dalej.
- Opłacone, ale nic nie dotarło: odzyskiwanie musi działać przy każdym uruchomieniu (komponent: `client.start()` i
  zamontowany `<Snap4IdResume>`), a obsługa dostarczenia musi kończyć się sukcesem (jest ponawiana, dopóki się nie
  uda).
- Linki przestają działać po 30 dniach: pliki należy kopiować od razu po dostarczeniu.

## Kontakt ze wsparciem

Należy podać **kod zamówienia**, identyfikator zlecenia, `paymentRef`, a przy wywołaniach Partner API `requestId`
błędu. Nigdy nie należy wysyłać potwierdzeń zakupu, kluczy ani pełnych podpisanych linków.

:::tip[Następny krok]
[FAQ](/pl/help/faq/).
:::
