---
title: Wypróbowanie od razu, bez konta
description: Przykładowa aplikacja mobilna lub demonstracyjny serwis internetowy na Państwa komputerze, z testową stroną Snap4ID - bez konta i bez prawdziwych płatności.
documents: [app-embed, web-embed]
sourceHash: '57f743b22a56'
sidebar:
  label: Wypróbowanie od razu
---

SDK zawiera przykładową aplikację i demonstracyjny serwis internetowy. Działają **na Państwa komputerze**, z testową
stroną Snap4ID uruchomioną obok: bez konta w Snap4ID i bez prawdziwych płatności. Potrzebne są git i Node 22 lub nowszy.

## Uruchomienie testowej strony Snap4ID

```sh
git clone https://github.com/lradomski10m/snap4id-sdk.git
cd snap4id-sdk
npm ci
npm run fake-page          # port 8090; leave it running
```

Potem, w drugim terminalu, wystarczy uruchomić jeden z dwóch przykładów.

## Aplikacja mobilna

Przykładowa aplikacja to build deweloperski w symulatorze iOS lub emulatorze Androida (nie Expo Go i nie aplikacja ze
sklepu). Kupuje w testowym sklepie. Dodatkowo potrzebny jest Xcode z symulatorem (macOS) albo Android Studio z
emulatorem. Z tego samego folderu:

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

1. Dotknąć **Get your photo**.
2. Na testowej stronie: **Create job** → **Process** → **Request purchase**, a potem **Buy** w oknie „Test purchase”.
3. **Complete** i **Back to app** (trzeba przewinąć w dół). Zamówienie z plikami jest w **My photos**.

Jeśli zamknąć aplikację zaraz po **Buy** i uruchomić ją ponownie, zdjęcie i tak dotrze.

Działa też telefon w tej samej sieci, z buildem deweloperskim zainstalowanym z komputera (`npx expo run:android
--device` albo `npx expo run:ios --device` z Państwa zespołem podpisującym Apple): stronę należy uruchomić poleceniem
`FAKE_SNAP4ID_HOST=0.0.0.0 npm run fake-page`, a jako origin podać adres komputera w sieci lokalnej:
`http://<LAN address>:8090`.

Więcej (własny kod sklepu, własny backend z partnerem `test-backend`, test UI w Maestro):
[README](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/README.md) przykładu. To samo we
własnej aplikacji: [testowy sklep](/pl/test/fake-store/).

## Serwis internetowy

To serwis szkoły jazdy z własnym niewielkim serwerem. Z folderu `snap4id-sdk`:

```sh
npm run --workspace examples/partner-portal dev    # the school unlocks the photo
# or: the student pays Snap4ID
PORTAL_PAYMENT=snap4id npm run --workspace examples/partner-portal dev
```

Należy otworzyć `http://127.0.0.1:8013` i wybrać kursanta. Kurs Anny obejmuje zdjęcie, kurs Jana nie, a zdjęcie Oli
czeka na akceptację biura.

1. Nacisnąć **Zrób zdjęcie do PKK**.
2. Na testowej stronie: **Create job** → **Process** → **Request purchase** (albo **Pay (test)**, gdy płaci kursant).
3. Pliki pojawiają się w oknie, a po chwili także na stronie kursanta.

Linki pod zdjęciem przełączają [sposoby pokazania](/pl/integrate/web/ways-to-show/): nasze okno, treść strony, własne
okno szkoły, JavaScript i React.

:::tip[Następny krok]
Własna integracja: [wybór konfiguracji aplikacji](/pl/choose-your-setup/) albo [dodanie do serwisu](/pl/integrate/web/).
:::
