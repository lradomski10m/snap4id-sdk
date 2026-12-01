---
title: Proces krok po kroku
description: Od otwarcia strony do plików w aplikacji - wszystkie wiadomości mostka po kolei, niezależnie od tego, kto sprawdza zakup.
documents: [embed-protocol, app-embed]
sourceHash: 'f21572975f55'
sidebar:
  label: Proces krok po kroku
  order: 1
---

Tak wygląda komunikacja niezależnie od sposobu hostowania strony. Komponent React Native wykonuje wszystkie kroki
hosta za Państwa; host natywny implementuje je samodzielnie (zob. [dowolna aplikacja natywna](/pl/integrate/native-app/)).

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

## 1. Otwarcie strony

Aplikacja ładuje na pełnym ekranie `https://snap4.id/embed/{partnerId}` (lub `/embed/{partnerId}/job/{jobId}`, aby
ponownie otworzyć zlecenie). Zanim uruchomi się jakikolwiek skrypt strony, wstrzykuje **shim**, który definiuje
mostek. W buildzie produkcyjnym ładowany jest wyłącznie `https://snap4.id`.

## 2. Handshake

Strona wysyła `hello` z informacją, kto sprawdza Państwa zakupy, i wskazuje Państwa produkt (identyfikator produktu
dla każdego sklepu przekazany Snap4ID przy wdrożeniu); aplikacja od razu odpowiada własnym `hello`: platforma, wersja
aplikacji, zgoda użytkownika na analitykę, możliwości ekranu końcowego (Zapisz / Udostępnij) oraz opcjonalne
nadpisania motywu i tekstów. Brak odpowiedzi w czasie handshake’u ⇒ `handshake_timeout`. Następnie aplikacja sprawdza
cenę produktu w swoim sklepie i wysyła ją (`price.result`) na przycisk zamówienia.

## 3. Zdjęcie i przetwarzanie

Użytkownik robi lub wybiera zdjęcie na stronie (aplikacja udostępnia aparat i wybór plików). Strona wysyła
`job.created` z identyfikatorem zlecenia, przetwarza zdjęcie i pokazuje podgląd oraz cenę. Nawigacja przechodzi
przez mostek: `stepChanged` podaje tytuł do nagłówka, `canGoBack` mówi, czy systemowy gest wstecz ma cofnąć stronę
(`back`), czy zamknąć proces.

## 4. Zakup

Użytkownik naciska przycisk zamówienia: `purchase.request { jobId, productId, paymentRef, storeBinding }`. Aplikacja
kupuje produkt konsumpcyjny z powiązaniem ze sklepem (App Store `appAccountToken`, Google Play `obfuscatedProfileId`),
dzięki czemu potwierdzenie wskazuje referencję płatności zlecenia. Zakup na razie pozostaje **niezakończony**.

## 5. Sprawdzenie potwierdzenia i odblokowanie

- **Sprawdza Snap4ID lub nasz serwer weryfikatora:** aplikacja odpowiada `purchase.result { status: 'succeeded', receipt }`; strona wysyła
  potwierdzenie do weryfikatora (Snap4ID lub Państwa serwera), który je sprawdza i odblokowuje zlecenie.
- **Własny backend:** aplikacja wysyła potwierdzenie do backendu, który je sprawdza i wywołuje `unlock` w Partner
  API; następnie aplikacja odpowiada `purchase.result { status: 'succeeded' }` bez potwierdzenia.

Szczegóły, ceny i zwroty: [płatności i zaufanie](/pl/how-it-works/payments-and-trust/).

## 6. Dostarczenie

Gdy zlecenie jest opłacone, a każdy plik ma link, strona wysyła `job.completed { jobId, orderCode, artifacts }`. To
sygnał do **zakończenia zakupu w sklepie** (gdy potwierdzenie sprawdziła strona) i **skopiowania plików**. Państwa backend może też
otrzymać podpisany webhook `job.paid`. Ekran końcowy pokazuje pliki (lub przekazuje je do Państwa interfejsu) i
wysyła `close`.

Czym są pliki i jak je przechowywać, pokazywać i udostępniać: [odbiór plików](/pl/how-it-works/receiving-files/).
Jeśli aplikacja zostanie przerwana w dowolnym momencie, kolejne uruchomienie kontynuuje: zob.
[dostarczanie i odzyskiwanie](/pl/how-it-works/delivery-and-recovery/).

:::tip[Następny krok]
[Płatności i zaufanie](/pl/how-it-works/payments-and-trust/): kto sprawdza potwierdzenie i dlaczego zakup pozostaje
niezakończony.
:::
