---
title: Szczegóły komponentu
description: Najważniejsze pola klienta, polityka originów, specyfika Androida, pliki, użytkownicy i odzyskiwanie bez interfejsu.
documents: [app-embed]
sourceHash: '2dd2557b1fba'
sidebar:
  label: Szczegóły komponentu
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
i nawigacja są akceptowane wyłącznie z dozwolonego originu. W aplikacji mobilnej strony nie należy owijać we własne iframe’y: sprawdzenie
originu widzi tylko ramkę główną.

## Android

Mostek musi istnieć przed pierwszym skryptem strony. Pakiet zawiera mały moduł natywny (autolinkowany; po instalacji
przebudować), który rejestruje go przez AndroidX WebKit `addDocumentStartJavaScript`. W WebView bez
`DOCUMENT_START_SCRIPT` strona i tak się połączy: czeka do 1,5 s na spóźniony mostek. Komponent obsługuje też aparat,
wybór plików na Androidzie i utratę procesu WebView (ponownie ładuje zlecenie).

## Pliki

`onCompleted` dostaje `{ jobId, orderCode, artifacts }` ([wszystkie pola](/pl/how-it-works/receiving-files/#co-dostaje-państwa-kod)).
Komponent sam niczego nie pobiera. Pomocnika należy wywołać w `onCompleted`: kopiuje każdy plik do
`snap4id/<namespace>/jobs/<jobId>/` w katalogu dokumentów aplikacji, zapisuje je w rejestrze, pomija pliki już
zapisane i **zgłasza błąd, dopóki wszystkie nie zostaną zapisane**, więc komponent wywoła `onCompleted` ponownie
(wygasły link powoduje też ponowne otwarcie zlecenia w celu pobrania świeżych danych).

```ts
// src/snap4id.ts
export const snap4id = createSnap4IdClient({
  partnerId: 'your-partner-id',
  purchases: 'built-in',
  onCompleted: (completion) => snap4id.downloadArtifacts(completion), // idempotent by jobId
});
```

Zapisane pliki są dostępne w `client.downloads`: `list()` i `forJob(jobId)` zwracają promise z zapisanymi plikami;
`subscribe(listener)` wywołuje `listener(files)` z pełną, zaktualizowaną listą po każdej zmianie i zwraca funkcję
anulującą subskrypcję. Każdy plik ma postać `{ jobId, code, title, mimeType, filename, localUri, bytes }`.

```tsx
// A list that follows new deliveries.
const [files, setFiles] = useState<DownloadedFile[]>([]);
useEffect(() => {
  void snap4id.downloads.list().then(setFiles);
  return snap4id.downloads.subscribe(setFiles);
}, []);
```

```tsx
// Show a job's main photo, and save or share any file.
const files = await snap4id.downloads.forJob(jobId);
const photo = files.find((f) => f.mimeType === 'image/jpeg');

<Image source={{ uri: photo.localUri }} style={{ width: 120, height: 150 }} />;
await snap4id.files.save(jobId, photo.code);  // to the photo library
await snap4id.files.share(jobId, photo.code); // the system share sheet
```

`client.files` używa zapisanej kopii, a gdy jej nie ma, tymczasowej kopii z ostatniego linku zlecenia. Błędy są
zgłaszane jako wyjątki; w trakcie procesu komponent raportuje je jako `save_failed` / `share_failed`. Kompletny ekran
„Moje zdjęcia” jest w repozytorium SDK: [`examples/partner-app/src/photos.ts`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/src/photos.ts).

## Logi

`onBridgeMessage` otrzymuje zanonimizowany ruch mostka (bez potwierdzeń, sekretów sklepu i parametrów podpisanych
linków). Komponent nie zapisuje ruchu mostka w pamięci; `persistBridgeLog` należy zostawić dla buildów
deweloperskich.

:::tip[Następny krok]
Konfiguracja sprawdzania zakupów: [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/),
[nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) lub [własny backend](/pl/set-up-payments/your-backend/).
:::
