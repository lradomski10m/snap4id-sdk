---
title: Wybór konfiguracji
description: Dwie decyzje - jak aplikacja hostuje stronę i kto sprawdza zakup - oraz gdzie opisano każde połączenie.
documents: [app-embed, embed-protocol, purchase-verifier]
sourceHash: '78a2353cb9a0'
sidebar:
  label: Wybór konfiguracji
---

Każda integracja opiera się na dwóch niezależnych wyborach. Każdy z nich można później zmienić; strona pozostaje
taka sama.

## 1. Jak aplikacja hostuje stronę

| | Komponent React Native | Dowolna aplikacja natywna |
| --- | --- | --- |
| **Dla** | aplikacji React Native / Expo | Swift / UIKit / SwiftUI, Kotlin / Java, Flutter, inne środowiska z WebView |
| **Do napisania** | konfiguracja klienta i jeden ekran | strona hosta w mostku: konfiguracja WebView, obsługa wiadomości, kod sklepu |
| **Mostek, odzyskiwanie, dostarczanie** | realizuje `@snap4id-sdk/app-embed` | Państwa kod, zgodnie z [protokołem mostka](/pl/reference/bridge-protocol/) |
| **Zakup w sklepie** | wbudowany (`expo-iap`) albo [własny kod sklepu](/pl/integrate/react-native/own-store/) | StoreKit 2 / Play Billing w aplikacji |
| **Start** | [Komponent React Native](/pl/integrate/react-native/) | [Dowolna aplikacja natywna](/pl/integrate/native-app/) |

## 2. Kto sp## 2. Kto sprawdza zakup?

Zanim Snap4ID udostępni pliki, ktoś musi sprawdzić potwierdzenie zakupu ze sklepu i odblokować zlecenie. To
sprawdzenie zawsze odbywa się na **serwerze**, nigdy w aplikacji: aplikację można zmodyfikować, więc sprawdzenie w
niej niczego nie dowodzi.

### Zakupy sprawdza Snap4ID czy Państwo?

| | Snap4ID sprawdza zakupy | Państwo sprawdzają |
| --- | --- | --- |
| **Jak** | strona wysyła potwierdzenie do Snap4ID, które je weryfikuje i odblokowuje zlecenie | Państwa serwer weryfikuje potwierdzenie, a następnie prosi Snap4ID o odblokowanie zlecenia żądaniem podpisanym Państwa kluczem |
| **Snap4ID potrzebuje** | szczegółów Państwa sklepu: bundle id iOS, pakietu Android, identyfikatorów produktów, publicznego klucza licencyjnego Play, akceptowanych środowisk. Przekazują je Państwo przy wdrożeniu; Snap4ID je konfiguruje i przechowuje klucz podpisujący | publicznego klucza Ed25519 (oraz identyfikatorów produktów) |
| **Utrzymują Państwo** | nic | serwer: zob. niżej |
| **Kiedy wybrać** | brak backendu albo brak potrzeby rejestrowania zakupów po stronie serwera | polityka wymaga sprawdzania we własnej infrastrukturze lub rejestr zakupów ma należeć do backendu |
| **Konfiguracja** | [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/) | jeden z dwóch sposobów poniżej |

### Państwo sprawdzają: nasz gotowy serwer czy własny kod backendu?

| | Nasz serwer weryfikatora | Własny backend |
| --- | --- | --- |
| **Jak** | wdrażają Państwo nasz gotowy serwer weryfikatora (tylko konfiguracja); strona Snap4ID wysyła do niego potwierdzenie, a on je weryfikuje i wysyła do Snap4ID podpisane żądanie odblokowania | aplikacja wysyła potwierdzenie do Państwa serwera, który je sprawdza (opcjonalnie naszą biblioteką weryfikatora) i wywołuje nasze API odblokowania |
| **Do napisania** | brak kodu: zmienne środowiskowe i dwa pliki konfiguracji | endpoint za Państwa uwierzytelnianiem użytkowników |
| **Aplikacja** | tak samo jak przy sprawdzaniu przez Snap4ID | przekazuje potwierdzenie do Państwa serwera (`onVerifyPurchase`) |
| **Konfiguracja** | [Państwo sprawdzają: nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) | [Państwo sprawdzają: własny backend](/pl/set-up-payments/your-backend/) |

Snap4ID zapisuje wybór w konfiguracji partnera, a aplikacja musi być z nim zgodna (w przeciwnym razie komponent React
Native zgłasza `trust_mode_mismatch`).

## Wybór połączenia

| Aplikacja | Snap4ID sprawdza | Państwo: nasz serwer weryfikatora | Państwo: własny backend |
| --- | --- | --- | --- |
| **React Native** | najmniej kodu. [Szybki start](/pl/integrate/react-native/) → [Snap4ID sprawdza](/pl/set-up-payments/snap4id-checks/) | [Szybki start](/pl/integrate/react-native/) → [nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) | [Szybki start](/pl/integrate/react-native/) + `onVerifyPurchase` → [własny backend](/pl/set-up-payments/your-backend/) |
| **Natywna (iOS / Android / Flutter)** | aplikacja przekazuje potwierdzenie stronie. [Host natywny](/pl/integrate/native-app/) → [Snap4ID sprawdza](/pl/set-up-payments/snap4id-checks/) | tak samo, strona wysyła je do Państwa serwera. [Host natywny](/pl/integrate/native-app/) → [nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) | aplikacja wysyła potwierdzenie do Państwa serwera. [Host natywny](/pl/integrate/native-app/) → [własny backend](/pl/set-up-payments/your-backend/) |

Nie mają Państwo pewności? Najlepiej zacząć od sprawdzania przez Snap4ID: późniejsza zmiana dotyczy tylko tego, kto
sprawdza potwierdzenie.

:::tip[Następny krok]
Proszę przeczytać, [jak przebiega proces](/pl/how-it-works/flow/), albo przejść od razu do
[komponentu React Native](/pl/integrate/react-native/) lub [dowolnej aplikacji natywnej](/pl/integrate/native-app/).
:::
