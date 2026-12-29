---
title: Try it now, no account
description: Run the example mobile app or the demo website on your computer against a fake Snap4ID page - no account, no real payment.
documents: [app-embed, web-embed]
sidebar:
  label: Try it now
---

The SDK has an example app and a demo website. Both run **on your computer**, against a fake Snap4ID page that runs
next to them: no Snap4ID account, no real payment. You need git and Node 22 or later.

## Start the fake Snap4ID page

```sh
git clone https://github.com/lradomski10m/snap4id-sdk.git
cd snap4id-sdk
npm ci
npm run fake-page          # port 8090; leave it running
```

Then, in a second terminal, start one of the two.

## A mobile app

The example app is a development build in the iOS simulator or the Android emulator (not Expo Go, not a download from
a store). It buys with a fake store. You also need Xcode with a simulator (macOS), or Android Studio with an emulator.
From the same folder:

```sh
cd examples/partner-app
APP_VARIANT=development \
EXPO_PUBLIC_SNAP4ID_ORIGIN=http://127.0.0.1:8090 \
EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \
EXPO_PUBLIC_SNAP4ID_TEST_STORE=1 \
npx expo run:ios
```

Android emulator: `EXPO_PUBLIC_SNAP4ID_ORIGIN=http://10.0.2.2:8090` and `npx expo run:android`. The first build takes
several minutes.

1. Tap **Get your photo**.
2. On the fake page: **Create job** → **Process** → **Request purchase**, then **Buy** in the "Test purchase" alert.
3. **Complete** and **Back to app** (scroll down to it). The order is in **My photos** with its files.

Kill the app right after **Buy** and start it again: the photo still arrives.

A phone on the same network works too, with a development build installed from your computer (`npx expo run:android
--device`, or `npx expo run:ios --device` with your Apple signing team): start the page with
`FAKE_SNAP4ID_HOST=0.0.0.0 npm run fake-page` and use your computer's LAN address as the origin:
`http://<LAN address>:8090`.

More (your own store code, your own backend with partner `test-backend`, a Maestro UI test): the example's
[README](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/README.md). The same setup in your
own app: [fake store](/test/fake-store/).

## A website

The demo is the website of a driving school, with its own small server. From the `snap4id-sdk` folder:

```sh
npm run --workspace examples/partner-portal dev    # the school unlocks the photo
# or: the student pays Snap4ID
PORTAL_PAYMENT=snap4id npm run --workspace examples/partner-portal dev
```

Open `http://127.0.0.1:8013` and pick a student. Anna's course includes a photo, Jan's does not, and Ola's waits for
the office to approve it.

1. Press **Zrób zdjęcie do PKK** ("Take the photo").
2. On the fake page: **Create job** → **Process** → **Request purchase** (or **Pay (test)** when the student pays).
3. The files show in the window, and soon on the student's page too.

The links under the photo switch between the [ways to show it](/integrate/web/ways-to-show/): our window, inside the
page, the school's own window, JavaScript and React.

:::tip[Next step]
Build it yourself: [choose your app setup](/choose-your-setup/), or [add it to your website](/integrate/web/).
:::
