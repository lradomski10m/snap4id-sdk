---
title: Testy zakupów w App Store
description: Pliki konfiguracji StoreKit w Xcode, konta sandbox Apple i TestFlight oraz okno sandbox dla produkcji i App Review.
documents: [app-embed, purchase-verifier]
sourceHash: '91703678a585'
sidebar:
  label: App Store
  order: 2
---

Symulatory nie kupią w prawdziwym App Store (sandbox, TestFlight): te zakupy i przerwanie aplikacji po zapłacie należy
sprawdzać na telefonie. Testowanie StoreKit w Xcode (niżej) działa także na symulatorze.

| Etap | Jak | Środowisko potwierdzenia | Akceptowane przez |
| --- | --- | --- | --- |
| Lokalnie, bez konta | **konfiguracja StoreKit** w Xcode (plik `.storekit`) z Państwa produktem konsumpcyjnym; uruchomienie z Xcode | `xcode` | tylko testowa strona Snap4ID i wdrożenia testowe |
| Sandbox | **konto sandbox Apple** (App Store Connect → Użytkownicy i dostęp → Sandbox) zalogowane w Ustawienia → App Store na telefonie | `sandbox` | produkcja, gdy otwarte jest okno sandbox |
| TestFlight | build w TestFlight; testerzy kupują z potwierdzeniami sandbox | `sandbox` | produkcja, gdy otwarte jest okno sandbox |

## StoreKit w Xcode

**Plik konfiguracji StoreKit** (`.storekit`) deklaruje produkty lokalnie (identyfikator, typ, cena, nazwy w językach).
Gdy Xcode uruchamia aplikację z tym plikiem wybranym w schemacie, StoreKit podaje produkty z pliku zamiast z App
Store: zakup pokazuje prawdziwy systemowy arkusz zakupu, nie wymaga konta Apple ani produktu w App Store Connect i
działa na symulatorze. Każda transakcja jest podpisana lokalnym certyfikatem Xcode i ma środowisko potwierdzenia
`xcode`; potwierdzenie w arkuszu brzmi **[Environment: Xcode]**.

1. File → New → File → StoreKit Configuration File; dodać produkt **konsumpcyjny** z Państwa identyfikatorem i ceną.
2. Product → Scheme → Edit Scheme → Run → Options → StoreKit Configuration: wybrać plik.
3. Uruchomić aplikację **z Xcode** (Product → Run). Plik działa tylko przy uruchomieniu z Xcode; aplikacja
   uruchomiona inaczej (z ekranu głównego, przez `xcrun simctl launch` albo z wiersza poleceń, np. `npx expo run:ios`)
   łączy się z prawdziwym sklepem.
4. Kupić w aplikacji: pojawia się arkusz zakupu zakończony „[Environment: Xcode]”. Debug → StoreKit → Manage
   Transactions pokazuje transakcje; w ten sposób można sprawdzić, że zakup pozostaje niezakończony do odblokowania.

Expo i React Native: `expo prebuild` generuje projekt Xcode i jego schemat od nowa, więc plik wybrany ręcznie znika
przy następnym prebuildzie. Należy dodać go do schematu małym pluginem konfiguracji, tylko w buildach deweloperskich.
Przykład partner-app w SDK ma taki plugin, plik StoreKit i skrypt przygotowujący uruchomienie
([`examples/partner-app/README.md`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/README.md), „Real purchase sheet”).

Potwierdzenia z Xcode są odrzucane przez produkcję (`environment_not_allowed`), dlatego używa się ich z
[testową stroną Snap4ID](/pl/test/fake-store/#testowa-strona-snap4id) (jej partnerzy sprzedają
`dev.snap4id.test.photo`: ten identyfikator produktu należy wpisać w pliku StoreKit) lub wdrożeniem testowym.

## Sandbox na produkcji

Produkcja akceptuje potwierdzenia `sandbox` tylko przy otwartym **oknie sandbox**: należy poprosić o nie Snap4ID, z
datą zakończenia, na własne testy i na **App Review** (który kupuje z potwierdzeniami sandbox na produkcji). Okno
wygasa samo. Gdy zakupy sprawdza Snap4ID, otwiera je Snap4ID; gdy sprawdzają Państwo, są to `allowed_environments` /
`sandbox_in_prod_until` we własnej konfiguracji.

Sprawdzenie: kupić, przerwać aplikację zaraz po zapłacie i otworzyć ją ponownie: zdjęcie dociera, a transakcja
zostaje zakończona dopiero wtedy.

:::tip[Następny krok]
[Google Play](/pl/test/google-play/) albo [uruchomienie](/pl/go-live/checklist/).
:::
