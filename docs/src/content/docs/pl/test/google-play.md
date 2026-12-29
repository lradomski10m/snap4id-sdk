---
title: Testy zakupów w Google Play
description: Ścieżki testów wewnętrznych, testerzy licencji i konta testowe dla zakupów Play Billing w Snap4ID.
documents: [app-embed, purchase-verifier]
sourceHash: '7fc1e596cb31'
sidebar:
  label: Google Play
---

Play Billing wymaga buildu zainstalowanego z Google Play (ścieżka testowa) i konta Google, które Play Console traktuje
jako testera. Emulatory ze Sklepem Play wystarczą do przejścia procesu; przerwanie po zapłacie należy sprawdzić na
telefonie.

## Konfiguracja

1. **Produkt.** Play Console → Zarabianie → Produkty w aplikacji: produkt konsumpcyjny z Państwa identyfikatorem,
   aktywny.
2. **Ścieżka.** Przesłać build wydaniowy (`.aab` podpisany kluczem przesyłania) na ścieżkę **testów wewnętrznych** i
   dodać do niej konta testerów; testerzy instalują aplikację z linku zaproszenia. Expo: `expo prebuild`, potem
   `./gradlew :app:bundleRelease` w `android/`; pełne polecenia są w [`examples/partner-app/README.md`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/README.md) w SDK
   („Google Play internal testing”).
3. **Testerzy licencji.** Ustawienia → Testowanie licencji: dodać te same konta. Ich zakupy korzystają z testowych
   metod płatności („Test card, always approves”, „…declines”, „Slow test card” dla zakupu oczekującego) i nigdy nie
   są obciążane.
4. **Klucz licencyjny.** Konfiguracja zarabiania → Licencjonowanie: publiczny klucz RSA w base64; potrzebuje go
   Snap4ID (gdy sprawdza zakupy) albo Państwa serwer do sprawdzania potwierdzeń.

## Środowisko

Zakupy testerów licencji są potwierdzeniami `sandbox`. Produkcja akceptuje je tylko przy otwartym **oknie sandbox**
(prośba do Snap4ID; przy Państwa backendzie własne `allowed_environments` / `sandbox_in_prod_until`). Zakup w złym
środowisku kończy się `environment_not_allowed`.

## Co sprawdzić

- Zakup jest dokonany z `obfuscatedProfileId` = `paymentRef` strony (inaczej `binding_mismatch`).
- „Slow test card” daje zakup oczekujący: musi przetrwać restart aplikacji i zostać odblokowany po zakończeniu.
- Przerwać aplikację zaraz po zapłacie i otworzyć ponownie: zdjęcie dociera, a zakup jest konsumowany dopiero wtedy.

:::tip[Następny krok]
[Testy sprawdzania zakupów](/pl/test/your-backend/) albo [lista kontrolna uruchomienia](/pl/go-live/checklist/).
:::
