---
title: Testy bez konta w sklepie
description: Testy jednostkowe z atrapami w pamięci, potem uruchomienia w symulatorze z testowym sklepem na testowej stronie Snap4ID z SDK.
documents: [app-embed, embed-protocol]
sourceHash: '8f58233e2921'
sidebar:
  label: Testowy sklep
  order: 1
---

Testy warto prowadzić warstwami: testy jednostkowe z atrapami w pamięci, uruchomienia w symulatorze na testowej
stronie Snap4ID z SDK, ze sklepem testowym, a następnie prawdziwe środowiska sandbox sklepów na telefonach
([App Store](/pl/test/app-store/), [Google Play](/pl/test/google-play/)).

## Testy jednostkowe: `@snap4id-sdk/app-embed/testing`

Nigdy nie importować w kodzie produkcyjnym.

| Eksport | Zastosowanie |
| --- | --- |
| `createTestClient(overrides)` | klient z portami w pamięci |
| `FakeStore` | port zakupów: `new FakeStore(dialog, store)`; okno odpowiada `succeed`, `cancel`, `fail` albo `pending`; `approvePending()` zatwierdza wszystkie oczekujące zakupy; potwierdzenia mają `kind: 'fake'`, `testOnly: true` |
| `ScriptedDialog` | okno `FakeStore` skryptowane w Państwa teście |
| `MemoryJsonStore`, `MemoryFileStore`, `RecordingMedia`, `ManualClock` | pamięć, pliki, biblioteka multimediów i czas pod Państwa kontrolą |
| `RecordingSender` | zapisuje, co host wysyła do strony |
| `FakeHostBackend` | atrapa backendu do testów trybu backend |
| `OneShotDevHooks` | symuluje przerwanie aplikacji w wybranym miejscu (`config.devHooks`, działa tylko w buildach deweloperskich) |

## Uruchomienia w symulatorze z testowym sklepem

W buildzie deweloperskim należy zastąpić sklep urządzenia sklepem testowym: okno „Zakup testowy” z przyciskami Buy /
Pending / Fail / Cancel, bez konta w sklepie. `hello` hosta podaje wtedy `platform: 'test'`, a jego potwierdzenia
(`kind: 'fake'`) akceptuje tylko wdrożenie testowe lub [testowa strona Snap4ID](#testowa-strona-snap4id); produkcja
ich odmawia.

Należy trzymać to w jednym pliku usuwanym przed wydaniem i ładować go wyłącznie pod `__DEV__` (przez `require`, aby
build wydaniowy w ogóle go nie zawierał). Zmienne `EXPO_PUBLIC_*` poniżej to **własne** ustawienia builda Państwa
aplikacji (komponent nie czyta żadnych zmiennych środowiskowych): można je nazwać dowolnie.

```ts
// src/dev-only.ts: DEVELOPMENT ONLY, delete before release.
import { createDevFakeStore } from '@snap4id-sdk/app-embed/dev';

/** `createSnap4IdClient` overrides for simulator runs; empty unless EXPO_PUBLIC_SNAP4ID_TEST_STORE=1. */
export function devOverrides() {
  if (process.env.EXPO_PUBLIC_SNAP4ID_TEST_STORE !== '1') return {};
  return { builtInStore: createDevFakeStore() };
}

/** A local Snap4ID origin (the fake page) from your build settings, else none (production). */
export const devOrigin = process.env.EXPO_PUBLIC_SNAP4ID_ORIGIN || undefined;
```

Klient z [kroku 2 szybkiego startu](/pl/integrate/react-native/#2-jeden-klient-na-proces-aplikacji), z dwoma
dodatkami deweloperskimi (`require` tylko dla developmentu i drugi argument):

```ts
// src/snap4id.ts
import { createSnap4IdClient } from '@snap4id-sdk/app-embed';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- require keeps the file out of release bundles
const dev: typeof import('./dev-only') | null = __DEV__ ? require('./dev-only') : null;

export const snap4id = createSnap4IdClient(
  {
    partnerId: process.env.EXPO_PUBLIC_SNAP4ID_PARTNER_ID ?? 'your-partner-id',
    ...(dev?.devOrigin ? { origin: dev.devOrigin } : {}),
    purchases: 'built-in',
      onCompleted: async (completion) => {
      // Called at least once per paid job until it resolves: key your work by completion.jobId.
      await snap4id.downloadArtifacts(completion);
    },
    onError: (error) => console.warn(error.code, error.message),
  },
  dev?.devOverrides() ?? {},
);
```

Metro wstawia wartości `EXPO_PUBLIC_*` podczas pakowania, a nie podczas budowania aplikacji natywnej: Metro
(`npx expo start` lub `npx expo run:ios`) należy uruchomić z tymi samymi zmiennymi, inaczej testowy sklep i lokalny
origin są po cichu wyłączone.

Testowy sklep sprzedaje dowolny produkt, o który poprosi strona (partnerzy testowej strony wskazują
`dev.snap4id.test.photo`), i wycenia każdy produkt na `$4.99`, więc strona pokazuje cenę na przycisku zamówienia bez
konfiguracji sklepu (`createDevFakeStore({ price: null })`: bez cen).

`createDevFakeStore()` przechowuje transakcje w pliku (przetrwają restart, jak niezakończone zakupy StoreKit) i
stosuje regułę ponownego zakupu sklepu urządzenia (na Androidzie kupiony produkt pozostaje własnością, dopóki nie
zostanie zakończony). Dla własnego okna lub pamięci: `createDevFakeStore({ dialog, store })` albo
`new FakeStore(dialog, store)` z `./testing` ([API komponentu](/pl/reference/component-api/#dev)).

Hosty natywne testuje się tak samo: z buildu debug wysłać `platform: 'test'` i
[potwierdzenie `fake`](/pl/reference/bridge-protocol/messages/#fake), na opisanej niżej testowej stronie Snap4ID.

## Testowa strona Snap4ID

Repozytorium SDK zawiera testową stronę Snap4ID w `tools/fake-snap4id-page/`: mały lokalny serwer (`:8090`), który
posługuje się protokołem mostka i Partner API jak Snap4ID, ale bez przetwarzania i płatności, i akceptuje
potwierdzenia testowego sklepu. W kopii repozytorium SDK (Node 22 lub nowszy):

```sh
npm ci
npm run fake-page          # http://127.0.0.1:8090; FAKE_SNAP4ID_HOST=0.0.0.0 for a phone on the same network
```

`/embed/{partnerId}` rozpoczyna zlecenie, `/embed/{partnerId}/job/{jobId}` je wznawia; `?auto=1` samodzielnie
wykonuje utworzenie, przetworzenie i zakup. Wbudowani są dwaj partnerzy:

| Identyfikator partnera | Kto sprawdza zakupy |
| --- | --- |
| `test-verifier` | zastępczy weryfikator strony (jak wtedy, gdy [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/)) |
| `test-backend` | Państwa własny backend, przez Partner API strony; strona wysyła też podpisane webhooki `job.paid` na `FAKE_SNAP4ID_WEBHOOK_URL` |

Obaj sprzedają produkt `dev.snap4id.test.photo`. Build deweloperski kieruje się na stronę przez
`origin: 'http://127.0.0.1:8090'` (emulator Androida: `http://10.0.2.2:8090`; telefon: adres LAN komputera). Buildy
deweloperskie dopuszczają te originy `http`; build wydaniowy dopuszcza tylko pętlę zwrotną i adresy emulatora, i to
wyłącznie z `allowLocalOrigins: true` w konfiguracji klienta (nigdy w buildzie, który Państwo publikują). Z dwoma
powyższymi plikami:

```sh
EXPO_PUBLIC_SNAP4ID_ORIGIN=http://127.0.0.1:8090 \
EXPO_PUBLIC_SNAP4ID_PARTNER_ID=test-verifier \
EXPO_PUBLIC_SNAP4ID_TEST_STORE=1 \
npx expo run:ios
```

Na testowej stronie przebieg to: **Create job** → **Process** → **Request purchase** → **Buy** (okno „Zakup
testowy”) → **Complete** → **Back to app**; pliki pojawiają się wtedy w `client.downloads` (testowa strona dostarcza trzy:
zdjęcie oraz arkusz do druku jako JPG i PDF; prawdziwa lista Snap4ID zależy od dokumentu). Strona jest wyższa niż
ekran telefonu: po **Complete** przycisk **Back to app** jest poniżej widocznego obszaru (w testach UI: przewinąć do
niego, np. `scrollUntilVisible` w Maestro). Proszę przerwać aplikację zaraz po **Buy** i uruchomić ją ponownie:
zdjęcie i tak dotrze (odzyskiwanie). Build deweloperski może pokazać systemowe pytanie „Open in …?” i menu
deweloperskie Expo nad aplikacją, przy pierwszym uruchomieniu i ponownie po restarcie (jak w sprawdzeniu
odzyskiwania): należy zamknąć oba (w testach UI: zamykać je po każdym uruchomieniu). Każdy element
strony ma stały identyfikator na potrzeby testów UI (Maestro, Detox, XCUITest); lista, zmienne środowiskowe i
endpointy znajdują się w `tools/fake-snap4id-page/README.md`.

Kompletna aplikacja działająca z tą stroną, z testem UI całego przebiegu w Maestro, to [`examples/partner-app`](https://github.com/lradomski10m/snap4id-sdk/tree/main/examples/partner-app) w SDK:
polecenia są w jej README ([`examples/partner-app/README.md`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/README.md)).

:::tip[Następny krok]
Prawdziwe zakupy: [App Store](/pl/test/app-store/) i [Google Play](/pl/test/google-play/).
:::
