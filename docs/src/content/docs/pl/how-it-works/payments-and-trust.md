---
title: Płatności i zaufanie
description: Jak zakup w sklepie staje się opłaconym zleceniem - powiązanie z referencją płatności, kto sprawdza zakup, potwierdzenie po odblokowaniu, ceny, duplikaty i sandbox.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api]
sourceHash: '4bb1649a29b8'
sidebar:
  order: 2
---

Użytkownik płaci **Państwu** w aplikacji, przez App Store lub Google Play; to Państwo są sprzedawcą (merchant of
record). Snap4ID udostępnia pliki dopiero po udowodnieniu zakupu: **odblokowaniu**.

## Powiązanie

Każde `purchase.request` zawiera nowy `paymentRef` (UUID v4). Aplikacja przekazuje go do zakupu w sklepie, jako App
Store `appAccountToken` lub Google Play `obfuscatedProfileId` (oba równe `storeBinding` w żądaniu). Sklep zapisuje go
w podpisanym potwierdzeniu, które w ten sposób dowodzi, jakie zlecenie opłacono. Potwierdzenie niepowiązane z
referencją jest odrzucane (`binding_mismatch`).

## Kto sprawdza zakup

Niezależnie od wybranego wariantu te same dwa kroki wykonuje **serwer**. **Nigdy nie dzieje się to w aplikacji**:
aplikację można zmodyfikować, więc sprawdzenie w niej niczego by nie dowodziło.

1. **Weryfikacja potwierdzenia**, offline, względem danych Państwa sklepu. App Store: JWS ze StoreKit ma łańcuch
   certyfikatów do certyfikatu głównego Apple i wskazuje Państwa bundle id, jeden z Państwa produktów,
   `appAccountToken` = referencja płatności, oraz nie jest cofnięty. Google Play: `originalJson` weryfikuje się
   Państwa publicznym kluczem licencyjnym Play i wskazuje Państwa pakiet, jeden z Państwa produktów,
   `obfuscatedProfileId` = referencja płatności, zakończony zakup. W obu przypadkach środowisko sklepu musi być
   jednym z akceptowanych przez Państwa.
2. **Prośba do Snap4ID o odblokowanie zlecenia**: `POST /api/v1/partner/jobs/{jobId}/unlock`, ze wskazaniem
   referencji płatności, produktu, identyfikatora transakcji i środowiska (oraz ceny; potwierdzenie jest dołączane
   wyłącznie do audytu), **podpisana kluczem Ed25519 zarejestrowanym dla Państwa identyfikatora partnera**. Snap4ID nie
   sprawdza potwierdzenia ponownie: ufa podpisowi.

| | Snap4ID sprawdza | Państwo: nasz serwer weryfikatora | Państwo: własny backend |
| --- | --- | --- | --- |
| Odbiera potwierdzenie | weryfikator Snap4ID, od strony | Państwa serwer weryfikatora, od strony | Państwa backend, od aplikacji |
| Weryfikuje je na podstawie | danych sklepu przekazanych Snap4ID | danych sklepu w konfiguracji Państwa serwera | Państwa kodu; sprawdzenia realizuje nasza [biblioteka weryfikatora](/pl/reference/purchase-verifier/) |
| Wywołuje odblokowanie | weryfikator Snap4ID | Państwa serwer weryfikatora | Państwa backend |
| Podpisuje wywołanie | klucz przechowywany przez Snap4ID dla Państwa identyfikatora partnera | Państwa klucz Ed25519 (na Państwa serwerze; część publiczna zarejestrowana w Snap4ID) | Państwa klucz Ed25519 (w menedżerze sekretów; część publiczna zarejestrowana w Snap4ID) |
| Snap4ID konfiguruje | dane Państwa sklepu i identyfikatory produktów | identyfikatory produktów, Państwa klucz publiczny, adres Państwa serwera | identyfikatory produktów, Państwa klucz publiczny |
| Państwa kod | brak | brak: tylko konfiguracja | endpoint |
| Konfiguracja | [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/) | [nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) | [własny backend](/pl/set-up-payments/your-backend/) |

Przy każdym odblokowaniu, niezależnie od wywołującego, Snap4ID sprawdza podpis (aktywny klucz Państwa partnera), czy
zlecenie należy do Państwa, czy referencja płatności została wydana dla tego zlecenia, czy produkt jest jednym z
Państwa produktów, czy środowisko jest dozwolone i zgodne z platformą, czy transakcja nie odblokowała innego
zlecenia oraz czy zlecenie nie jest już opłacone (`already_paid`: ten zakup należy zwrócić).

Wybór jest częścią konfiguracji partnera w Snap4ID. Strona podaje go w `hello`; komponent React Native porównuje go z
aplikacją (obecne `onVerifyPurchase` ⇒ własny backend) i przy niezgodności zgłasza `trust_mode_mismatch`.

## Potwierdzenie po odblokowaniu

Zakup produktu konsumpcyjnego zakończony przed odblokowaniem zlecenia można stracić: jeśli aplikacja zostanie w tym
czasie przerwana, sklep już go nie zwróci i nikt nie udowodni płatności. Dlatego zakup pozostaje **niezakończony**,
dopóki odblokowanie nie zostanie potwierdzone:

- sprawdza Snap4ID lub Państwa serwer weryfikatora: gdy dla zlecenia przyjdzie `job.completed`;
- sprawdza Państwa własny backend: gdy backend odpowie, że odblokował zlecenie.

Wtedy należy go zakończyć (acknowledge / consume), jeden raz. Biblioteki, które same kończą zakupy (domyślnie
RevenueCat), łamią tę zasadę: należy użyć trybu obserwatora albo wbudowanego sklepu komponentu.

## Ceny

Strona pokazuje zlokalizowaną cenę produktu ze sklepu na przycisku zamówienia. Produkt to Państwa element zakupu w
aplikacji; Snap4ID zna jego identyfikator dla każdego sklepu z wdrożenia, więc strona go wskazuje, a aplikacja tylko
sprawdza jego cenę w sklepie (`price.result`). Na iOS weryfikator
odczytuje pobraną cenę z podpisanej transakcji; potwierdzenia Google Play nie zawierają ceny, więc host podaje znaną
mu cenę ze sklepu (`purchase.result.price`).

## Duplikaty i zwroty

Jeśli zlecenie jest już opłacone, a przyjdzie dla niego kolejny zakup (np. „Zapytaj o zakup” zatwierdzone po tym,
jak użytkownik kupił ponownie), odblokowanie zwraca `already_paid`. Dodatkowy zakup zostaje zakończony, aby sklep go
więcej nie zwracał, i zgłoszony jako `duplicate_purchase` (z `paymentRef`, a gdy kupiła go Państwa aplikacja także z
`jobId` / `transactionId`). **Należy go zwrócić.** Transakcja, która odblokowała już inne zlecenie, jest odrzucana
(`transaction_already_used`).

## Środowiska sklepu

Produkcja akceptuje wyłącznie potwierdzenia `production`. Na potrzeby App Review, które kupuje z potwierdzeniami
sandbox na produkcji, Snap4ID może akceptować `sandbox` do uzgodnionej daty; okno wygasa samo. Potwierdzenia z
konfiguracji StoreKit w Xcode oraz testowe potwierdzenia SDK nigdy nie są akceptowane na produkcji. Zob.
[testy](/pl/test/app-store/).

:::tip[Następny krok]
[Odbiór plików](/pl/how-it-works/receiving-files/): co aplikacja otrzymuje po płatności i jak to zachować.
:::
