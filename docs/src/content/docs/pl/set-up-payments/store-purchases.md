---
title: Zakupy w sklepie w aplikacji
description: Jak zakup w App Store lub Google Play odblokowuje zdjęcie - wszystkie wiadomości po kolei, referencja płatności, sprawdzenie potwierdzenia, zakończenie po odblokowaniu, ceny, duplikaty i przerwanie aplikacji.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api]
sourceHash: 'cbe8eaac65dd'
sidebar:
  label: Jak to działa
---

Użytkownik kupuje zdjęcie od **Państwa**, jako produkt konsumpcyjny w aplikacji. Serwer sprawdza potwierdzenie zakupu ze
sklepu i odblokowuje zdjęcie. Z naszym komponentem React Native i jego wbudowanym sklepem żadnego z poniższych kroków nie
trzeba pisać; mimo to warto przeczytać o [zakończeniu po odblokowaniu](#zakończenie-po-odblokowaniu) i
[duplikatach](#duplikaty-i-zwroty).

## Wszystkie wiadomości po kolei

```mermaid
sequenceDiagram
  autonumber
  participant P as Strona Snap4ID
  participant H as Państwa aplikacja (host)
  participant S as Sklep
  participant R as Sprawdzenie zakupu
  participant SV as Snap4ID

  H->>P: otwarcie https://snap4.id/embed/{partnerId} (najpierw wstrzyknięty shim)
  P->>H: hello (trustMode, productIds)
  H-->>P: odpowiedź hello (platforma, zgoda)
  H-->>P: price.result (cena produktu ze sklepu)
  P->>SV: przesłanie i przetworzenie zdjęcia
  P->>H: job.created
  P->>H: purchase.request (productId, paymentRef)
  H->>S: zakup powiązany z paymentRef
  S-->>H: zakup + potwierdzenie (niezakończony)
  H->>R: potwierdzenie (przez stronę lub do Państwa backendu)
  R->>SV: weryfikacja i odblokowanie zlecenia
  H-->>P: purchase.result
  SV-->>P: zlecenie opłacone, linki podpisane
  P->>H: job.completed (orderCode, pliki)
  H->>S: zakończenie zakupu
  H->>H: skopiowanie plików
  P->>H: close
```

Co robić na każdym kroku we własnym hoście natywnym, mówi [kontrakt hosta](/pl/integrate/native-app/).

## Zakup należy do jednego zdjęcia

Każde `purchase.request` zawiera nowy `paymentRef` (UUID v4). Aplikacja przekazuje go do zakupu w sklepie, jako App
Store `appAccountToken` lub Google Play `obfuscatedProfileId` (oba równe `storeBinding` w żądaniu). Sklep zapisuje go w
podpisanym potwierdzeniu, które w ten sposób dowodzi, za które zdjęcie zapłacono. Potwierdzenie bez właściwej referencji
jest odrzucane (`binding_mismatch`).

## Sprawdzenie potwierdzenia

Niezależnie od tego, kto sprawdza, te same dwa kroki wykonuje **serwer**:

1. **Weryfikacja potwierdzenia**, offline, względem danych Państwa sklepu. App Store: JWS ze StoreKit ma łańcuch
   certyfikatów do certyfikatu głównego Apple i wskazuje Państwa bundle id, jeden z Państwa produktów,
   `appAccountToken` = referencja płatności, oraz nie jest cofnięty. Google Play: `originalJson` weryfikuje się
   Państwa publicznym kluczem licencyjnym Play i wskazuje Państwa pakiet, jeden z Państwa produktów,
   `obfuscatedProfileId` = referencja płatności, zakończony zakup. W obu przypadkach środowisko sklepu musi być
   jednym z akceptowanych przez Państwa.
2. **Prośba do Snap4ID o odblokowanie zlecenia**: `POST /api/v1/partner/jobs/{jobId}/unlock`, ze wskazaniem
   referencji płatności, produktu, identyfikatora transakcji i środowiska (oraz ceny; potwierdzenie jest dołączane
   wyłącznie do audytu), podpisana kluczem Ed25519 zarejestrowanym dla Państwa identyfikatora partnera. Snap4ID nie
   sprawdza potwierdzenia ponownie: ufa podpisowi. Oprócz tego, co jest
   [sprawdzane przy każdym odblokowaniu](/pl/how-it-works/payments-and-trust/), produkt musi być jednym z Państwa
   produktów, a środowisko dozwolone i zgodne z platformą.

Kto to robi, w szczegółach (wybór ułatwi [wybór konfiguracji aplikacji](/pl/choose-your-setup/#2-kto-sprawdza-zakup)):

| | Snap4ID sprawdza | Państwo: nasz serwer weryfikatora | Państwo: własny backend |
| --- | --- | --- | --- |
| Odbiera potwierdzenie | weryfikator Snap4ID, od strony | Państwa serwer weryfikatora, od strony | Państwa backend, od aplikacji |
| Weryfikuje je na podstawie | danych sklepu przekazanych Snap4ID | danych sklepu w konfiguracji Państwa serwera | Państwa kodu; sprawdzenia realizuje nasza [biblioteka weryfikatora](/pl/reference/purchase-verifier/) |
| Podpisuje odblokowanie | kluczem przechowywanym przez Snap4ID dla Państwa identyfikatora partnera | Państwa kluczem Ed25519, na Państwa serwerze | Państwa kluczem Ed25519, w menedżerze sekretów |
| Snap4ID konfiguruje | dane Państwa sklepu i identyfikatory produktów | identyfikatory produktów, Państwa klucz publiczny, adres Państwa serwera | identyfikatory produktów, Państwa klucz publiczny |
| Konfiguracja | [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/) | [nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) | [własny backend](/pl/set-up-payments/your-backend/) |

Aplikacja musi być zgodna z tym, co Snap4ID ma w Państwa konfiguracji. Strona podaje to w `hello`; komponent React Native
porównuje to z aplikacją (obecne `onVerifyPurchase` ⇒ własny backend) i przy niezgodności zgłasza `trust_mode_mismatch`.

## Zakończenie po odblokowaniu

Jeśli zakup zostanie zakończony przed odblokowaniem zdjęcia, a aplikacja zostanie w tym czasie przerwana, sklep już go nie
zwróci i nikt nie udowodni płatności. Dlatego zakup pozostaje **niezakończony**, dopóki odblokowanie nie zostanie
potwierdzone:

- sprawdza Snap4ID lub Państwa serwer weryfikatora: gdy dla zlecenia przyjdzie `job.completed`;
- sprawdza Państwa własny backend: gdy backend odpowie, że odblokował zlecenie.

Wtedy należy go zakończyć (acknowledge / consume), jeden raz. Biblioteki, które same kończą zakupy (domyślnie
RevenueCat), łamią tę zasadę: należy użyć trybu obserwatora albo wbudowanego sklepu komponentu.

## Ceny

Przycisk zamówienia pokazuje zlokalizowaną cenę ze sklepu. Produkt to Państwa element zakupu w aplikacji; Snap4ID zna
jego identyfikator dla każdego sklepu z wdrożenia. Strona wskazuje więc produkt, a aplikacja tylko sprawdza jego cenę
(`price.result`).

Na iOS pobrana cena jest odczytywana z podpisanej transakcji. Potwierdzenia Google Play nie zawierają ceny, więc
aplikacja podaje znaną jej cenę ze sklepu (`purchase.result.price`).

## Duplikaty i zwroty

Dla już opłaconego zdjęcia może przyjść drugi zakup, na przykład „Zapytaj o zakup” zatwierdzone po tym, jak użytkownik
kupił ponownie. Odblokowanie odpowiada wtedy `already_paid`. Dodatkowy zakup jest zgłaszany jako `duplicate_purchase` (z
`paymentRef`, a gdy kupiła go Państwa aplikacja, także z `jobId` / `transactionId`) i kończony, aby sklep go więcej nie
zwracał. **Należy go zwrócić**, raz dla każdej transakcji: przerwanie aplikacji może powtórzyć zgłoszenie, ale nigdy go
nie zgubi.

Transakcja, która odblokowała już inne zdjęcie, jest odrzucana (`transaction_already_used`).

## Gdy aplikacja zostanie przerwana

| Przerwano, gdy… | Przy kolejnym uruchomieniu |
| --- | --- |
| był otwarty arkusz sklepu | zatwierdzony zakup zostaje znaleziony wśród niezakończonych zakupów sklepu i odblokowany; oczekujący pozostaje oczekujący (do 24 h) |
| po zapłacie, przed odblokowaniem | zakup jest nadal niezakończony: zostaje odblokowany ponownie, co jest bezpieczne |
| po odblokowaniu, przed dotarciem plików | zlecenie zostaje otwarte ponownie w tle i dostarczone |
| w trakcie zapisu plików | dostarczenie tego samego zlecenia przebiega ponownie |

`onCompleted` / `job.completed` może więc przyjść dla zlecenia więcej niż raz: pliki należy zapisywać według `jobId`.
Komponent wywołuje `onCompleted`, dopóki się nie powiedzie, i jeszcze raz, jeśli aplikacja zostanie przerwana zaraz potem.

## Środowiska sklepu

Produkcja akceptuje wyłącznie potwierdzenia `production`. App Review kupuje na produkcji z potwierdzeniami sandbox, więc
Snap4ID może akceptować `sandbox` do uzgodnionej daty; potem kończy się to samo. Potwierdzenia z konfiguracji StoreKit w
Xcode oraz z testowego sklepu SDK nigdy nie są akceptowane na produkcji. Zob. [testy](/pl/test/app-store/).

:::tip[Następny krok]
Konfiguracja sprawdzania: [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/),
[nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) albo
[własny backend](/pl/set-up-payments/your-backend/).
:::
