---
title: Protokół mostka
description: Protokół mostka hosta 1.0 między stroną Snap4ID a aplikacją - transport, koperta, wersjonowanie, przegląd wiadomości i punkty wejścia pakietu.
documents: [embed-protocol]
sourceHash: '31483c102473'
sidebar:
  label: Protokół mostka
  order: 1
---

Strona Snap4ID i aplikacja komunikują się przez WebView kopertami JSON. `@snap4id-sdk/embed-protocol` deklaruje każdą
wiadomość raz (typy TypeScript, walidatory Zod, schematy JSON); komponent React Native implementuje stronę hosta, a
[host natywny](/pl/integrate/native-app/) implementuje ją na podstawie tego samego kontraktu. Wszystkie pola:
[wiadomości mostka](/pl/reference/bridge-protocol/messages/). Wszystkie kody: [kody błędów](/pl/reference/errors/).

## Transport

| Kierunek | Jak |
| --- | --- |
| strona → host | strona wywołuje `window.Snap4IdHost.postMessage(json)`, zdefiniowane przez **shim** wstrzykiwany przez hosta na starcie dokumentu; shim przekazuje ciąg do kodu natywnego |
| host → strona | host wykonuje `window.__snap4idHostDeliver(json)`; shim kolejkuje wiadomości, dopóki strona nie wywoła `Snap4IdHost.ready()` |

`hostShimSource(postExpression)` buduje shim; między platformami różni się tylko wyrażenie przekazujące (React Native
`window.ReactNativeWebView.postMessage(json)`, iOS `webkit.messageHandlers.<name>.postMessage(json)`, Android
`<object>.postMessage(json)`). `deliverScript(json)` buduje wywołanie dostarczające. Gotowe shimy:
[iOS](/pl/integrate/native-app/ios/#shim), [Android](/pl/integrate/native-app/android/#shim). Lekko spóźniony shim jest
tolerowany: strona czeka do 1,5 s, zanim pokaże „brak mostka”.

## Koperta

```json
{ "v": 1, "id": "<uuid>", "type": "<message type>", "payload": {}, "replyTo": "<id of the request, optional>" }
```

| Pole | Typ | Wymagane | Opis |
| --- | --- | --- | --- |
| `v` | `1` | tak | Wersja koperty; każda inna jest odrzucana (`unsupported_protocol`) |
| `id` | string | tak | Unikalne dla wiadomości (UUID) |
| `type` | string | tak | Typ wiadomości, poniżej |
| `payload` | object | tak | Walidowane zależnie od `type` |
| `replyTo` | string | | `id`, na które jest odpowiedź: w `hello` hosta i w `price.result` (obie odpowiadają na `hello` strony) oraz w `purchase.result` na żądanie |

## Kto sprawdza zakup (tryb zaufania)

W protokole to, kto sprawdza zakupy, nazywa się **trybem zaufania**; strona podaje go w swoim `hello` (`trustMode`):

| Państwa konfiguracja | Tryb zaufania |
| --- | --- |
| [Snap4ID sprawdza zakupy](/pl/set-up-payments/snap4id-checks/) oraz [Państwo sprawdzają: nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/) | `verifier`: strona wysyła potwierdzenie na adres weryfikatora (Snap4ID lub Państwa serwera); weryfikator je sprawdza i wywołuje `unlock` w Partner API, podpisując kluczem, który przechowuje |
| [Państwo sprawdzają: własny backend](/pl/set-up-payments/your-backend/) | `backend`: host przekazuje potwierdzenie do Państwa backendu, który je sprawdza i wywołuje `unlock` w Partner API, podpisując Państwa kluczem |

## Wersjonowanie

Wersja protokołu to `"1.0"`, wymieniana w `hello`. Ta sama wersja major = zgodność; inna kończy sesję krytycznym
`unsupported_protocol`. Wersje minor są addytywne: nieznane klucze treści są pomijane, nigdy odrzucane, i mogą pojawić
się nowe kody błędów (nieznany kod niekrytyczny należy traktować jak wpis w logu).

## Wiadomości

| Strona → host | | Host → strona | |
| --- | --- | --- | --- |
| [`hello`](/pl/reference/bridge-protocol/messages/#hello) | zawsze pierwsza; wskazuje produkt | [`hello`](/pl/reference/bridge-protocol/messages/#hello-1) | odpowiedź na `hello` strony |
| [`job.created`](/pl/reference/bridge-protocol/messages/#jobcreated) | nowe zlecenie | [`price.result`](/pl/reference/bridge-protocol/messages/#priceresult) | cena ze sklepu, po Państwa `hello` |
| [`purchase.request`](/pl/reference/bridge-protocol/messages/#purchaserequest) | sprzedaż zdjęcia | [`purchase.result`](/pl/reference/bridge-protocol/messages/#purchaseresult) | odpowiedź na żądanie lub niezamówiona |
| [`job.completed`](/pl/reference/bridge-protocol/messages/#jobcompleted) | opłacone, pliki gotowe | [`back`](/pl/reference/bridge-protocol/messages/#back) | systemowy gest wstecz |
| [`artifact.save`](/pl/reference/bridge-protocol/messages/#artifactsave), [`artifact.share`](/pl/reference/bridge-protocol/messages/#artifactshare) | naciśnięto Zapisz / Udostępnij | [`consent.changed`](/pl/reference/bridge-protocol/messages/#consentchanged) | zmiana zgody na analitykę |
| [`stepChanged`](/pl/reference/bridge-protocol/messages/#stepchanged), [`canGoBack`](/pl/reference/bridge-protocol/messages/#cangoback), [`close`](/pl/reference/bridge-protocol/messages/#close) | nawigacja | [`error`](/pl/reference/bridge-protocol/messages/#error-1) | `invalid_message`, `unsupported_protocol` |
| [`error`](/pl/reference/bridge-protocol/messages/#error) | błąd strony | | |

## Typy wspólne

- `Money` = `{ amount_minor, currency }`: liczba całkowita w jednostkach podrzędnych i kod ISO 4217, np.
  `{ "amount_minor": 1999, "currency": "PLN" }`.
- `Receipt`: `app-store` (JWS StoreKit 2), `play` (dane zakupu + podpis) lub `fake` (tylko testy), zob.
  [potwierdzenia zakupu](/pl/reference/bridge-protocol/messages/#potwierdzenia-zakupu).
- `consent` = `{ statistics?, marketing? }`: analityka tylko przy `statistics` równym `true`; marketing nigdy nie jest
  używany.

## Punkty wejścia pakietu

| Wejście | Działa w | Zawartość |
| --- | --- | --- |
| `@snap4id-sdk/embed-protocol` | wszędzie | wersje, schematy, `parseWebToHost` / `parseHostToWeb` (nigdy nie zgłaszają wyjątku), `createWebToHost` / `createHostToWeb`, kody błędów, potwierdzenia, `storeBindingFor`, zasady zgód, nadpisania hosta, `hostShimSource`, `deliverScript` |
| `@snap4id-sdk/embed-protocol/page` | przeglądarka | `createPageBridge`, strona transportu po stronie strony |
| `@snap4id-sdk/embed-protocol/node` | Node | podpisywanie żądań Partner API (`signRequest`, `verifyRequest`), podpisywanie webhooków, klucze testowe |
