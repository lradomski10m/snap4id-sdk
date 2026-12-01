---
title: Wypróbowanie od razu, bez konta
description: Przykładowa aplikacja SDK uruchomiona na Państwa komputerze, w symulatorze iOS lub emulatorze Androida, na testowej stronie Snap4ID z testowym sklepem - bez konta w Snap4ID ani w sklepie, bez zakupów.
documents: [app-embed]
sourceHash: '13356574e92d'
sidebar:
  label: Wypróbowanie od razu
---

Przykładowa aplikacja SDK działa **na Państwa komputerze**: jako build deweloperski w symulatorze iOS lub emulatorze
Androida (nie w Expo Go i nie jako aplikacja pobrana ze sklepu). Otwiera testową stronę Snap4ID uruchomioną obok i
kupuje w testowym sklepie: bez konta w Snap4ID, bez konta w sklepie, bez prawdziwego zakupu.

Potrzebne są: git, Node 22 lub nowszy oraz Xcode z symulatorem (macOS) albo Android Studio z emulatorem.

## 1. Uruchomienie testowej strony Snap4ID

```sh
git clone https://github.com/lradomski10m/snap4id-sdk.git
cd snap4id-sdk
npm ci
npm run fake-page          # http://127.0.0.1:8090; proszę zostawić uruchomioną
```

## 2. Uruchomienie przykładowej aplikacji

W drugim terminalu, w tej samej kopii repozytorium:

```sh
cd examples/partner-app
APP_VARIANT=development \
EXPO_PUBLIC_SNAP4ID_ORIGIN=http://127.0.0.1:8090 \
EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \
EXPO_PUBLIC_SNAP4ID_TEST_STORE=1 \
npx expo run:ios
```

Emulator Androida: `EXPO_PUBLIC_SNAP4ID_ORIGIN=http://10.0.2.2:8090` i `npx expo run:android`. Pierwszy build trwa
kilka minut.

Działa też telefon w tej samej sieci, z buildem deweloperskim zainstalowanym z komputera (`npx expo run:android
--device` albo `npx expo run:ios --device` z Państwa zespołem podpisującym Apple): stronę należy uruchomić poleceniem
`FAKE_SNAP4ID_HOST=0.0.0.0 npm run fake-page`, a jako origin podać adres komputera w sieci lokalnej:
`http://<LAN address>:8090`.

## 3. Zakup zdjęcia

Proszę dotknąć **Get your photo**. Na testowej stronie: **Create job** → **Process** → **Request purchase**, w oknie
„Test purchase” wybrać **Buy**, a potem **Complete** i **Back to app** (trzeba przewinąć w dół). Zamówienie wraz z
plikami jest w **My photos**. Jeśli zamknąć aplikację zaraz po **Buy** i uruchomić ją ponownie, zdjęcie i tak dotrze
(odzyskiwanie).

Więcej (własny kod sklepu, własny backend z partnerem `test-backend`, test UI w Maestro):
[README](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/README.md) przykładu. To samo we
własnej aplikacji: [testowy sklep](/pl/test/fake-store/).

:::tip[Następny krok]
Dodanie komponentu do aplikacji: [szybki start](/pl/integrate/react-native/). Prawdziwe zakupy na `https://snap4.id`:
[identyfikator partnera](/pl/go-live/onboarding/).
:::
