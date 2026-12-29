---
title: Słowniczek
description: Pojęcia używane w tej dokumentacji, w jednym miejscu - najpierw wspólne, potem dla aplikacji mobilnych i serwisów internetowych.
documents: [app-embed, embed-protocol, partner-api, purchase-verifier, web-embed]
sourceHash: '7a0db240bf87'
---

## Wspólne

| Pojęcie | Znaczenie |
| --- | --- |
| **Strona** | Strona internetowa Snap4ID pod `https://snap4.id/embed/{partnerId}`, w Państwa aplikacji lub serwisie: zdjęcie, podgląd, zamówienie, ekran końcowy |
| **Identyfikator partnera** | Państwa identyfikator w Snap4ID, nadany przy wdrożeniu; część adresu strony |
| **Zlecenie (job)** | Jedno zamówienie zdjęcia. Identyfikator ma postać `eu-6f1c2b9e-…`; zlecenie istnieje 30 dni |
| **Kod zamówienia** | Sześć znaków (np. `7K3M9Q`) widocznych dla użytkownika i podawanych wsparciu |
| **Odblokowanie** | Oznaczenie zlecenia jako opłaconego. Może to zrobić tylko serwer i dopiero wtedy pliki są udostępniane |
| **Referencja płatności (`paymentRef`)** | Nowy UUID dla każdego żądania zamówienia; wiąże płatność ze zleceniem |
| **Plik wynikowy (artifact)** | Jeden dostarczony plik: główne zdjęcie, arkusz do druku (JPG i PDF), przezroczysty PNG |
| **Ekran końcowy** | Ostatni krok strony: wszystkie pliki, tylko zdjęcie albo nic |
| **Partner API** | Podpisane API serwer–serwer: odblokowanie zlecenia, odczyt zlecenia, klucze webhooka |

## Aplikacja mobilna

| Pojęcie | Znaczenie |
| --- | --- |
| **Aplikacja hosta** | Państwa aplikacja, która pokazuje stronę w WebView |
| **Komponent** | `@snap4id-sdk/app-embed`, implementacja strony hosta dla React Native |
| **Mostek** | Kanał wiadomości między stroną a aplikacją: [protokół mostka](/pl/reference/bridge-protocol/) |
| **Shim** | Krótki skrypt wstrzykiwany przez aplikację przed skryptami strony; definiuje mostek |
| **Potwierdzenie zakupu (receipt)** | Podpisany przez sklep dowód zakupu: JWS StoreKit 2 albo dane zakupu Play z podpisem |
| **Powiązanie ze sklepem** | Miejsce zapisu referencji płatności w zakupie: App Store `appAccountToken`, Google Play `obfuscatedProfileId` |
| **Sprawdzenie zakupu** | Kto sprawdza potwierdzenia i odblokowuje: Snap4ID albo Państwo. W protokole nazywa się to [trybem zaufania](/pl/reference/bridge-protocol/#kto-sprawdza-zakup-tryb-zaufania) |
| **Weryfikator** | Usługa sprawdzająca potwierdzenie względem danych Państwa sklepu i odblokowująca zlecenie: weryfikator Snap4ID albo nasz gotowy serwer weryfikatora uruchomiony przez Państwa |
| **Biblioteka weryfikatora** | `@snap4id-sdk/purchase-verifier`: te same sprawdzenia dla Państwa backendu |
| **Zakończenie / konsumpcja** | Poinformowanie sklepu, że zakup produktu konsumpcyjnego jest zakończony. Tylko po odblokowaniu, inaczej przerwana aplikacja go traci |
| **Sprzedawca (merchant of record)** | Podmiot, któremu płaci sklep i od którego kupuje użytkownik: Państwo |

## Serwis internetowy

| Pojęcie | Znaczenie |
| --- | --- |
| **Skrypt** | `v1.js` albo `@snap4id-sdk/web-embed` z npm: pokazuje stronę w Państwa serwisie |
| **Dozwolone adresy** | Adresy, które mogą pokazywać Państwa stronę Snap4ID; listę prowadzi Snap4ID |
| **Odblokowują Państwo** | To Państwo decydują, kto dostaje zdjęcie, a odblokowuje je Państwa serwer (`partner`) |
| **Użytkownik płaci Snap4ID** | Płatność odbywa się na stronie i to ona odblokowuje zdjęcie (`snap4id`) |
| **Kredyt na zdjęcie** | Jedno opłacone lub zaakceptowane zdjęcie w Państwa bazie; jeden kredyt odblokowuje jedno zdjęcie |

:::tip[Następny krok]
[Przebieg procesu](/pl/how-it-works/flow/): od otwarcia strony do plików.
:::
