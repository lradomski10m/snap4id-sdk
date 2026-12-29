---
title: Przebieg procesu
description: Od otwarcia strony Snap4ID do gotowych plików - co jest wspólne, a potem krok po kroku w aplikacji mobilnej i w serwisie internetowym.
documents: [embed-protocol, app-embed, web-embed]
sourceHash: 'e1b81060015d'
---

Każde zdjęcie przechodzi przez te same cztery kroki:

1. **Otwarcie.** Aplikacja lub serwis otwiera stronę Snap4ID i wymienia z nią informacje, dopóki jest otwarta.
2. **Zdjęcie.** Użytkownik robi lub wybiera zdjęcie. Snap4ID tworzy dla niego **zlecenie**, podaje Państwu jego
   identyfikator, przetwarza zdjęcie i pokazuje podgląd.
3. **Płatność lub odblokowanie.** Użytkownik naciska przycisk zamówienia. Zdjęcie zostaje opłacone lub przyznane, a serwer
   je odblokowuje.
4. **Pliki.** Strona pokazuje pliki i informuje Państwa, że zdjęcie jest gotowe.

Użytkownik może przerwać w dowolnym momencie i [wrócić](/pl/how-it-works/delivery-and-recovery/).

## W aplikacji

Aplikacja otwiera stronę w WebView, na pełnym ekranie. [Komponent React Native](/pl/integrate/react-native/) wykonuje
wszystkie kroki za Państwa; [inna aplikacja natywna](/pl/integrate/native-app/) robi to sama.

```mermaid
sequenceDiagram
  autonumber
  participant P as Strona Snap4ID
  participant H as Państwa aplikacja
  participant S as Sklep
  participant R as Sprawdzenie zakupu (serwer)
  participant SV as Snap4ID

  H->>P: otwarcie strony w WebView
  P->>H: zdjęcie rozpoczęte (identyfikator zlecenia)
  P->>H: użytkownik nacisnął przycisk zamówienia
  H->>S: zakup zdjęcia
  S-->>H: zakup i jego potwierdzenie
  H->>R: potwierdzenie (przez stronę lub z aplikacji)
  R->>SV: potwierdzenie poprawne: podpisane odblokowanie
  SV-->>P: zlecenie opłacone, pliki gotowe
  P->>H: zdjęcie gotowe, z plikami
  H->>S: zakończenie zakupu
```

Zakup sprawdza Snap4ID albo Państwo. Wszystkie wiadomości i zasady, które chronią opłacone zdjęcie:
[zakupy w sklepie](/pl/set-up-payments/store-purchases/).

## W serwisie internetowym

Nasz [skrypt](/pl/integrate/web/) otwiera stronę w ramce (iframe) i z nią rozmawia. Żadnych wiadomości nie trzeba pisać
samodzielnie.

Gdy zdjęcie **odblokowują Państwo**:

```mermaid
sequenceDiagram
  autonumber
  participant P as Strona Snap4ID
  participant H as Państwa strona (skrypt)
  participant B as Państwa serwer
  participant SV as Snap4ID

  H->>P: otwarcie strony w ramce (iframe)
  P->>H: zdjęcie rozpoczęte (identyfikator zlecenia)
  H->>B: zapisanie, czyje to zdjęcie
  P->>H: użytkownik nacisnął przycisk zamówienia
  H->>B: żądanie odblokowania z sesją użytkownika
  B->>SV: podpisane odblokowanie
  B-->>H: unlocked, pending lub denied
  SV-->>P: zlecenie opłacone, pliki gotowe
  P->>H: zdjęcie gotowe
```

Gdy **użytkownik płaci Snap4ID**, płatność odbywa się na stronie. Kroki od 4 do 7 odpadają: nie ma czego odblokowywać.

Co trzeba zbudować w każdym wariancie: [płatności w serwisie](/pl/integrate/web/payments/).

:::tip[Następny krok]
[Płatność i odblokowanie](/pl/how-it-works/payments-and-trust/): kto komu płaci i dlaczego zawsze decyduje serwer.
:::
