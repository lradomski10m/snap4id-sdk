---
title: Słowniczek
description: Pojęcia używane w tej dokumentacji, w jednym miejscu.
documents: [app-embed, embed-protocol, partner-api, purchase-verifier]
sourceHash: '7336c495c499'
---

| Pojęcie | Znaczenie |
| --- | --- |
| **Aplikacja hosta** | Państwa aplikacja mobilna, która hostuje stronę Snap4ID w WebView |
| **Strona** | Strona internetowa Snap4ID pod `https://snap4.id/embed/{partnerId}`: zdjęcie, podgląd, zamówienie, ekran końcowy |
| **Mostek** | Kanał wiadomości między stroną a aplikacją: koperty JSON przesyłane mechanizmem wiadomości skryptów WebView. Kontrakt: [protokół mostka](/pl/reference/bridge-protocol/) |
| **Shim** | Krótki skrypt wstrzykiwany przez aplikację przed skryptami strony; definiuje globalne obiekty mostka |
| **Komponent** | `@snap4id-sdk/app-embed`, implementacja strony hosta dla React Native |
| **Identyfikator partnera** | Państwa identyfikator w Snap4ID, nadany przy wdrożeniu; część adresu strony |
| **Zlecenie (job)** | Jedno zamówienie zdjęcia. Identyfikator ma postać `eu-6f1c2b9e-…`; zlecenie istnieje 30 dni |
| **Kod zamówienia** | Sześć znaków (np. `7K3M9Q`) widocznych dla użytkownika i podawanych wsparciu |
| **Referencja płatności (`paymentRef`)** | Nowy UUID dla każdego żądania zakupu; zapisywany w zakupie, aby potwierdzenie wskazywało opłacone zlecenie |
| **Powiązanie ze sklepem** | Miejsce zapisu referencji w zakupie: App Store `appAccountToken`, Google Play `obfuscatedProfileId` |
| **Potwierdzenie zakupu (receipt)** | Podpisany przez sklep dowód zakupu: JWS StoreKit 2 albo dane zakupu Play z podpisem |
| **Odblokowanie** | Oznaczenie zlecenia jako opłaconego po sprawdzeniu potwierdzenia; dopiero wtedy pliki są udostępniane |
| **Sprawdzenie zakupu** | Kto sprawdza potwierdzenia i odblokowuje: Snap4ID albo Państwo (nasz serwer weryfikatora lub własny backend). W protokole nazywa się to trybem zaufania, zob. [protokół mostka](/pl/reference/bridge-protocol/#kto-sprawdza-zakup-tryb-zaufania) |
| **Weryfikator** | Usługa sprawdzająca potwierdzenie względem danych Państwa sklepu i odblokowująca zlecenie: weryfikator Snap4ID albo nasz gotowy serwer weryfikatora uruchomiony przez Państwa |
| **Biblioteka weryfikatora** | `@snap4id-sdk/purchase-verifier`: te same sprawdzenia dla Państwa backendu (lub jako gotowy serwer) |
| **Partner API** | Podpisane API serwer–serwer: odblokowanie zlecenia, odczyt zlecenia, klucze webhooka |
| **Zakończenie / konsumpcja** | Poinformowanie sklepu, że zakup produktu konsumpcyjnego jest zakończony. Tylko po odblokowaniu, inaczej przerwana aplikacja go traci |
| **Plik wynikowy (artifact)** | Jeden dostarczony plik: główne zdjęcie, arkusz do druku (JPG i PDF), przezroczysty PNG |
| **Ekran końcowy** | Ostatni krok strony: wszystkie pliki, tylko zdjęcie albo nic (pliki pokazuje aplikacja) |
| **Sprzedawca (merchant of record)** | Podmiot, któremu płaci sklep i od którego kupuje użytkownik: Państwo |

:::tip[Następny krok]
[Wybór konfiguracji](/pl/choose-your-setup/).
:::
