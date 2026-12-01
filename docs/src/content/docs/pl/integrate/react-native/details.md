---
title: Szczegóły komponentu
description: Najważniejsze pola klienta, polityka originów, specyfika Androida, pliki, użytkownicy i odzyskiwanie bez interfejsu.
documents: [app-embed]
sourceHash: 'aaab5af4b49a'
sidebar:
  label: Szczegóły komponentu
  order: 3
---

## Klient

`createSnap4IdClient(config)` raz na proces aplikacji; przy błędnej konfiguracji zgłasza `ConfigurationError`
(`configuration_invalid`). Pola, które kształtują integrację (wszystkie pola: [API komponentu](/pl/reference/component-api/)):

| Pole | Znaczenie |
| --- | --- |
| `partnerId` | z wdrożenia |
| `purchases` | `'built-in'` lub [własny kod sklepu](/pl/integrate/react-native/own-store/) |
| `onVerifyPurchase` | obecne ⇒ zakupy sprawdza Państwa własny backend ([własny backend](/pl/set-up-payments/your-backend/)); brak ⇒ potwierdzenie sprawdza strona (Snap4ID lub [nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/)) |
| `onCompleted(completion)` | co najmniej raz na opłacone zlecenie, aż zakończy się sukcesem |
| `onError(error)` | typowane błędy: [kody błędów](/pl/reference/errors/#onerror-komponentu) |
| `namespace` | osobny dla każdego zalogowanego użytkownika, aby każdy miał własne zlecenia i zakupy |
| `theme`, `copy` | opcjonalne nadpisania [motywu](/pl/customize/theme/) i [tekstów](/pl/customize/texts/) |
| `origin` | domyślnie `https://snap4.id`; w buildach produkcyjnych nie ustawiać |

`client.start()` należy wywołać przy każdym uruchomieniu aplikacji: podłącza nasłuch sklepu i uruchamia odzyskiwanie.
W zadaniu w tle, przed jakimkolwiek interfejsem, to samo robi `await recover(config)`.

## Produkt i jego cena

Produkt to element zakupu w aplikacji, który tworzą Państwo w swoim sklepie (App Store Connect, Google Play Console).
Jego identyfikator przekazują Państwo Snap4ID przy wdrożeniu, po jednym na sklep; aplikacja niczego nie konfiguruje.
Strona wskazuje produkt i prosi komponent o jego cenę ze sklepu, którą pokazuje na przycisku zamówienia:

1. `hello` strony zawiera Państwa identyfikatory z konfiguracji partnera: `{ "ios": "pl.example.app.idphoto",
   "android": "pl.example.app.idphoto" }`.
2. Komponent od razu odpowiada na `hello`, potem sprawdza cenę identyfikatora dla swojego sklepu (wbudowany sklep przez
   `expo-iap`; [własny kod sklepu](/pl/integrate/react-native/own-store/) przez `getPrice`) i wysyła ją stronie
   ([`price.result`](/pl/reference/bridge-protocol/messages/#priceresult)):

   ```json
   { "products": { "pl.example.app.idphoto": { "amount_minor": 1999, "currency": "PLN", "display_price": "19,99 zł" } } }
   ```

Brak ceny (brak identyfikatora dla tego sklepu, sklep nie zna produktu, błąd sklepu) ⇒ strona pokazuje przycisk
zamówienia bez ceny, a `onError` dostaje niekrytyczny `price_unavailable` z identyfikatorem.

## Ekran procesu

- `onStateChange` podaje krok (`capture`, `processing`, `payment`, `done`) i tytuł do nagłówka.
- Gest wstecz na Androidzie cofa stronę, dopóki to możliwe, a potem wywołuje `onClose({ reason: 'back' })`.
- `<Snap4IdResume client>` (raz, blisko korzenia) ponownie otwiera zlecenia z kolejki w ukrytych WebView, po jednym.
- Ekran końcowy i Zapisz / Udostępnij: [ekran końcowy](/pl/customize/done-screen/).

## Polityka originów

W buildach produkcyjnych proces otwiera wyłącznie `https://snap4.id` (oraz dokładne originy HTTPS z
`trustedOrigins`, tylko dla przekazanego Państwu środowiska przedprodukcyjnego Snap4ID). Buildy deweloperskie
dopuszczają też `http://127.0.0.1:<port>`, `http://10.0.2.2:<port>` (emulator Androida) i prywatne adresy w sieci
LAN, aby telefon mógł połączyć się z komputerem deweloperskim. **Testowy** build wydaniowy (np. do testów StoreKit lub Play na
[testowej stronie Snap4ID](/pl/test/fake-store/#testowa-strona-snap4id)) może ładować `http://127.0.0.1:<port>` i
`http://10.0.2.2:<port>` z `allowLocalOrigins: true`, nigdy publicznych hostów `http` ani adresów LAN; nigdy nie
należy ustawiać tego w buildzie, który Państwo publikują. Wszystko inne kończy się `origin_rejected`. Wiadomości
i nawigacja są akceptowane wyłącznie z dozwolonego originu. Strony nie należy owijać we własne iframe’y: sprawdzenie
originu widzi tylko ramkę główną.

## Android

Mostek musi istnieć przed pierwszym skryptem strony. Pakiet zawiera mały moduł natywny (autolinkowany; po instalacji
przebudować), który rejestruje go przez AndroidX WebKit `addDocumentStartJavaScript`. W WebView bez
`DOCUMENT_START_SCRIPT` strona i tak się połączy: czeka do 1,5 s na spóźniony mostek. Komponent obsługuje też aparat,
wybór plików na Androidzie i utratę procesu WebView (ponownie ładuje zlecenie).

## Pliki

`onCompleted` otrzymuje `{ jobId, orderCode, artifacts }`, każdy plik `{ code, title, mimeType, filename, url,
expiresAt }` (na przykład główne zdjęcie, obraz i PDF arkusza do druku, przezroczysty PNG: lista zależy od dokumentu). `client.downloadArtifacts(completion)`
kopiuje je do pamięci aplikacji i zwraca błąd, dopóki wszystkie nie zostaną zapisane, więc komponent ponownie wywoła
`onCompleted`. `client.files` zapisuje lub udostępnia zapisany plik (a w razie jego braku tymczasową kopię z linku); `client.downloads`
zwraca zapisane pliki. Szczegóły i przykłady: [odbiór plików](/pl/how-it-works/receiving-files/).

## Logi

`onBridgeMessage` otrzymuje zanonimizowany ruch mostka (bez potwierdzeń, sekretów sklepu i parametrów podpisanych
linków). Komponent nie zapisuje ruchu mostka w pamięci; `persistBridgeLog` należy zostawić dla buildów
deweloperskich.

:::tip[Następny krok]
Konfiguracja płatności: [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/),
[nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) lub [własny backend](/pl/set-up-payments/your-backend/).
:::
