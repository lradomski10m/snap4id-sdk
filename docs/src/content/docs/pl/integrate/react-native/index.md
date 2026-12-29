---
title: Dodanie komponentu React Native
description: Najmniejsza działająca integracja - aplikacja Expo z wbudowanym sklepem komponentu - w czterech krokach.
documents: [app-embed]
sourceHash: 'fd1a3a86ebd6'
sidebar:
  label: Szybki start
---

:::tip[Na początek]
- **Wypróbowanie od razu, bez konta:** [przykładowa aplikacja](/pl/try-it/#aplikacja-mobilna) na Państwa komputerze (symulator iOS
  lub emulator Androida) z testową stroną Snap4ID i testowym sklepem. Bez zakupów.
- **Uruchomienie produkcyjne:** [identyfikator partnera](/pl/go-live/onboarding/) od Snap4ID; ta strona łączy
  następnie aplikację z `https://snap4.id`.
- **Korzystają Państwo z agenta AI do programowania?** [Instalacja umiejętności Snap4ID](/pl/reference/agent-context/#instalacja-umiejętności).
:::

W React Native `@snap4id-sdk/app-embed` stanowi całą stronę hosta: otwiera stronę, wstrzykuje mostek przed skryptami
strony, odpowiada na każdą wiadomość, przeprowadza zakup w sklepie, kończy go po odblokowaniu, dostarcza pliki i
odzyskuje stan po przerwaniu aplikacji. Do napisania pozostaje konfiguracja klienta i jeden ekran.

Cały kod źródłowy SDK (pakiety, przykłady i ta dokumentacja) znajduje się w publicznym repozytorium GitHub [lradomski10m/snap4id-sdk](https://github.com/lradomski10m/snap4id-sdk).

## Zanim Państwo zaczną

- **Identyfikator partnera** z [wdrożenia w Snap4ID](/pl/go-live/onboarding/) oraz jeden **konsumpcyjny** produkt zakupu w aplikacji w każdym
  sklepie, którego identyfikator przekazali Państwo Snap4ID przy wdrożeniu (aplikacja go nie konfiguruje: strona go
  wskazuje i pokazuje jego cenę ze sklepu).
- Aplikacja Expo (SDK 58, React Native 0.88) z **buildem deweloperskim** (`expo-dev-client`): komponent zawiera kod
  natywny, więc Expo Go nie zadziała.
- Fragmenty kodu korzystają z **Expo Router** z układem domyślnego szablonu `npx create-expo-app` (SDK 58): trasy w
  `src/app/`, klient w `src/snap4id.ts`. Główny układ szablonu to pasek kart z ekranami demonstracyjnymi: należy go
  zastąpić stosem (Stack) z kroku 3, a `src/app/index.tsx` własnym ekranem głównym, po czym usunąć demonstracyjne pliki
  szablonu (`src/app/explore.tsx`, `src/components/`, `src/hooks/`, `src/constants/`, `src/global.css`): nic już z
  nich nie korzysta, a niektóre powodują błędy `tsc` i `npx expo lint`. Albo zachować własne karty i dodać `flow`
  jako pełnoekranową trasę głównego Stack. Trasy w `app/` (starsze szablony)? Klienta należy importować z
  `'../src/snap4id'`. Inny nawigator działa tak samo: należy uruchomić klienta i zamontować `<Snap4IdResume>` w
  komponencie głównym, a `<Snap4IdFlow>` renderować na własnym ekranie pełnoekranowym, pod nieprzezroczystym
  nagłówkiem.
- Decyzja, kto sprawdza zakupy ([wybór konfiguracji aplikacji](/pl/choose-your-setup/)). Na tej stronie sprawdza je Snap4ID;
  dla własnego backendu dochodzi jeden callback (krok 2).

## 1. Instalacja

```sh
npx expo install expo-dev-client react-native-webview expo-iap expo-file-system expo-media-library expo-sharing expo-constants
npm install @snap4id-sdk/app-embed
```

Plugin konfiguracyjny komponentu należy dodać do `plugins` w `app.json` (`npx expo install` dodał tam już `expo-iap`
i niektóre inne; należy je zachować):

```json
{
  "expo": {
    "plugins": ["@snap4id-sdk/app-embed", "expo-iap"]
  }
}
```

(W `app.config.ts` ta sama lista: `plugins: ['@snap4id-sdk/app-embed', 'expo-iap']`.) Plugin konfiguracyjny zapisuje
opisy uprawnień do aparatu i biblioteki zdjęć oraz uprawnienie aparatu na Androidzie. `expo-media-library` dodaje własne, szersze
uprawnienia multimediów Androida: aby je ograniczyć przed wydaniem w Play, zob.
[plugin konfiguracyjny](/pl/reference/component-api/#plugin-konfiguracyjny). Następnie należy przebudować aplikację.

## 2. Jeden klient na proces aplikacji

```ts
// src/snap4id.ts
import { createSnap4IdClient } from '@snap4id-sdk/app-embed';

export const snap4id = createSnap4IdClient({
  partnerId: 'your-partner-id',
  purchases: 'built-in',
  onCompleted: async (completion) => {
    // Called at least once per paid job until it resolves: key your work by completion.jobId.
    await snap4id.downloadArtifacts(completion); // copies the files into your app's storage
  },
  onError: (error) => console.warn(error.code, error.message),
  // Your backend checks receipts? Add onVerifyPurchase: see Store purchases → You check: your own backend.
});
```

## 3. Uruchomienie i montaż komponentu wznawiania

```tsx
// src/app/_layout.tsx (replaces the template's tab layout)
import { Snap4IdResume } from '@snap4id-sdk/app-embed';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { snap4id } from '../snap4id';

export default function Layout() {
  useEffect(() => {
    void snap4id.start(); // recovery: unfinished purchases, paid jobs not yet delivered
  }, []);
  return (
    <>
      {/* An opaque header: the flow's WebView must start below it (a transparent header covers the page). */}
      <Stack screenOptions={{ headerTransparent: false }}>
        <Stack.Screen name="index" options={{ title: 'My photos' }} />
        <Stack.Screen name="flow" options={{ title: '' }} />
      </Stack>
      <Snap4IdResume client={snap4id} />
    </>
  );
}
```

## 4. Ekran procesu

```tsx
// src/app/flow.tsx
import { Snap4IdFlow } from '@snap4id-sdk/app-embed';
import { useNavigation } from 'expo-router';
import { snap4id } from '../snap4id';

// Your app's own analytics consent for Snap4ID's page; undefined ⇒ analytics stay off.
const statisticsConsent: boolean | undefined = undefined;

export default function Flow() {
  const navigation = useNavigation();
  return (
    <Snap4IdFlow
      client={snap4id}
      consent={{ statistics: statisticsConsent }}
      onStateChange={({ title }) => navigation.setOptions({ title })}
      onClose={() => navigation.goBack()}
    />
  );
}
```

Ekran należy renderować na pełnym ekranie pod własnym, nieprzezroczystym nagłówkiem (lub, bez nagłówka, w widoku
safe-area): strona nie ma własnej ramki. Otwiera się go z ekranu głównego przez `router.push('/flow')`. Aby ponownie
otworzyć zlecenie, należy przekazać `jobId`.

Co otrzymuje `onCompleted` i jak pokazywać, zapisywać i udostępniać zapisane pliki:
[pliki](/pl/integrate/react-native/details/#pliki).

## Wypróbowanie

Integrację można uruchomić w symulatorze na testowej stronie Snap4ID z SDK, z testowym sklepem, bez konta w Snap4ID ani
w sklepie: [testowy sklep](/pl/test/fake-store/) (dwa małe dodatki tylko dla developmentu w `src/snap4id.ts`, potem
`npm run fake-page` w kopii repozytorium SDK). Kompletna aplikacja do skopiowania znajduje się w repozytorium SDK w
[`examples/partner-app`](https://github.com/lradomski10m/snap4id-sdk/tree/main/examples/partner-app):
[wypróbowanie od razu](/pl/try-it/#aplikacja-mobilna).

Mają Państwo już kod sklepu (lub RevenueCat)? Zamiast `'built-in'` proszę użyć
[własnego kodu sklepu](/pl/integrate/react-native/own-store/). Wszystkie opcje:
[szczegóły komponentu](/pl/integrate/react-native/details/) i [API komponentu](/pl/reference/component-api/).

:::tip[Następny krok]
Konfiguracja sprawdzania zakupów: [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/) (co przekazać Snap4ID),
[nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) lub [własny backend](/pl/set-up-payments/your-backend/).
:::
