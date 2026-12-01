---
title: Snap4ID sprawdza zakupy
description: Sprawdzanie zakupów przez Snap4ID - co Snap4ID musi wiedzieć o Państwa sklepie, co przekazać przy wdrożeniu i co Snap4ID konfiguruje i przechowuje za Państwa.
documents: [purchase-verifier, app-embed]
sourceHash: '8b058741559d'
sidebar:
  label: Snap4ID sprawdza zakupy
  order: 1
---

Gdy zakupy sprawdza Snap4ID, nie utrzymują Państwo żadnego serwera. Aplikacja przekazuje potwierdzenie zakupu
stronie; strona wysyła je do weryfikatora Snap4ID (`https://snap4.id/verifier`), który je sprawdza i odblokowuje
zlecenie.

**Wymaga to, aby Snap4ID znało szczegóły Państwa sklepu**: potwierdzenie dowodzi czegokolwiek tylko wtedy, gdy jest
sprawdzane względem Państwa aplikacji i produktów. Przekazują je Państwo raz, przy wdrożeniu, a Snap4ID je
konfiguruje. Gdy potwierdzenie przejdzie weryfikację, weryfikator prosi Snap4ID o odblokowanie zlecenia żądaniem
podpisanym kluczem, który Snap4ID przechowuje dla Państwa identyfikatora partnera.

## Co przekazać Snap4ID

| Element | Przykład | Gdzie go znaleźć |
| --- | --- | --- |
| Bundle id iOS | `pl.example.app` | target w Xcode / App Store Connect |
| Nazwa pakietu Android | `pl.example.app` | `applicationId` / Play Console |
| Identyfikatory produktów | `pl.example.app.idphoto` (jeden produkt konsumpcyjny na cenę, w każdym sklepie) | produkty w aplikacji w App Store Connect / Play Console |
| Publiczny klucz licencyjny Play | `MIIBIjANBgkqh…` (RSA w base64) | Play Console → Konfiguracja zarabiania → Licencjonowanie |
| Akceptowane środowiska | `production`; okno `sandbox` dla App Review lub własnych testów (do określonej daty) | plan wydań |
| Platformy | iOS, Android lub obie | |

Proszę przekazywać wyłącznie te publiczne identyfikatory: bez sekretów sklepu, kluczy App Store Connect ani plików kont
usług. Wycofane identyfikatory produktów pozostają na liście przez 30 dni, aby ponowienia starych zakupów nadal
przechodziły weryfikację.

## Co robi Snap4ID

- Zapisuje te dane w konfiguracji partnera i ustawia ją na „Snap4ID sprawdza zakupy”.
- **Przechowuje klucz podpisujący weryfikatora** używany do odblokowania: w tym wariancie nie widzą Państwo żadnego klucza
  i nim nie zarządzają.
- Samo uwierzytelnia stronę wobec weryfikatora (App Check): po stronie aplikacji nie trzeba nic konfigurować.
- Na życzenie otwiera i zamyka okna sandbox (wygasają same).

## Co robi aplikacja

- **React Native:** nic dodatkowego. W konfiguracji klienta nie należy podawać `onVerifyPurchase`.
- **Host natywny:** odpowiada `purchase.result { status: 'succeeded', receipt }` i kończy zakup po przyjściu
  `job.completed` ([kontrakt hosta](/pl/integrate/native-app/)).

W obu przypadkach potwierdzenie jest sprawdzane na serwerze Snap4ID, nigdy w aplikacji.

To samo sprawdzenie we własnej infrastrukturze? [Państwo sprawdzają: nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/).

## Gdy weryfikator odmawia

| Kod | Typowa przyczyna |
| --- | --- |
| `binding_mismatch` | zakupu nie dokonano z `appAccountToken` / `obfuscatedProfileId` = `paymentRef` |
| `unknown_product` | identyfikator produktu, którego Snap4ID nie zna: należy go przekazać |
| `environment_not_allowed` | zakup sandbox na produkcji bez okna sandbox albo potwierdzenie z Xcode / testowe |
| `invalid_receipt` | zły bundle id / nazwa pakietu, zły klucz Play albo cofnięty zakup |

Strona zgłasza ostateczną odmowę jako `unlock_rejected`; wszystkie kody: [kody błędów](/pl/reference/errors/#weryfikator-zakupów).

:::tip[Następny krok]
[Dostosowanie strony](/pl/customize/theme/), a następnie [testy](/pl/test/fake-store/).
:::
