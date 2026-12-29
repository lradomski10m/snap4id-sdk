---
title: Hostowanie strony w dowolnej aplikacji natywnej
description: Co robi host natywny (iOS, Android, Flutter lub dowolne środowisko z WebView), aby osadzić Snap4ID - kontrakt mostka jako lista kontrolna.
documents: [embed-protocol]
sourceHash: 'd695699bbff2'
sidebar:
  label: Kontrakt hosta
---

Bez React Native aplikacja sama implementuje stronę hosta w mostku. To niewielkie, dobrze określone zadanie: WebView,
skrypt wstrzykiwany na starcie dokumentu, obsługa wiadomości i Państwa kod sklepu. Kontraktem jest
[protokół mostka](/pl/reference/bridge-protocol/); szczegóły pól opisano w
[wiadomościach mostka](/pl/reference/bridge-protocol/messages/). Przewodniki dla platform:
[iOS](/pl/integrate/native-app/ios/) i [Android](/pl/integrate/native-app/android/).

Hosty w TypeScript mogą korzystać bezpośrednio z `@snap4id-sdk/embed-protocol` (`parseWebToHost`, `createHostToWeb`,
`hostShimSource`, `deliverScript`). Inne języki korzystają ze schematów JSON dostarczanych w katalogu `schema/` oraz
z gotowego tekstu shimu na stronach platform.

## Co robi host

1. **Ładuje wyłącznie Snap4ID.** Otwiera na pełnym ekranie `https://snap4.id/embed/{partnerId}` (lub
   `/embed/{partnerId}/job/{jobId}`, aby ponownie otworzyć zlecenie). Dopuszcza nawigację ramki głównej i wiadomości
   wyłącznie z `https://snap4.id`; inne linki otwiera poza WebView albo wcale.
2. **Wstrzykuje shim na starcie dokumentu.** Krótki skrypt, przed jakimkolwiek skryptem strony, definiuje
   `window.Snap4IdHost`. Jedyną częścią zależną od platformy jest linia przekazująca wiadomość do kodu natywnego
   (`webkit.messageHandlers…` na iOS, Państwa obiekt JavaScript na Androidzie). Jeśli WebView wstrzyknie go z
   opóźnieniem, strona czeka do 1,5 s.
3. **Odbiera wiadomości.** Każda wiadomość strony przychodzi jako jeden ciąg JSON: `{ v: 1, id, type, payload,
   replyTo? }`. Należy ją zwalidować; na nieprawidłową wiadomość oczekującą odpowiedzi odpowiada się
   `error { code: 'invalid_message' }`.
4. **Wysyła wiadomości**, uruchamiając funkcję dostarczającą shimu z ciągiem JSON:
   `window.__snap4idHostDeliver(json)`. Shim kolejkuje wiadomości, dopóki strona nie jest gotowa.
5. **Odpowiada na `hello`** od razu własnym `hello` (`replyTo` = `id` wiadomości `hello` strony): `protocolVersion:
   '1.0'`, `platform`, `appVersion`, `consent` użytkownika, `capabilities`. Sprawdza, czy `trustMode` strony odpowiada
   konfiguracji. Następnie **wysyła cenę**: `hello` strony wskazuje Państwa produkt dla każdego sklepu (`productIds`,
   identyfikatory przekazane Snap4ID przy wdrożeniu; aplikacja żadnych nie konfiguruje). Sprawdza identyfikator dla
   swojego sklepu i odpowiada `price.result { products }` (`replyTo` = `id` wiadomości `hello` strony; `products: {}`,
   gdy sklep nie ma ceny), które strona pokazuje na przycisku zamówienia. Nigdy nie wstrzymuje `hello` na czas zapytania
   do sklepu.
6. **Sprzedaje po `purchase.request`.** Kupuje produkt konsumpcyjny `productId` powiązany z `paymentRef` (StoreKit
   `appAccountToken`, Play `obfuscatedProfileId`) i pozostawia zakup **niezakończony**. Następnie, zależnie od tego,
   kto sprawdza zakupy:
   - *Snap4ID lub nasz serwer weryfikatora:* odpowiada `purchase.result { status: 'succeeded', receipt }`; potwierdzenie sprawdza
     strona;
   - *własny backend:* wysyła potwierdzenie do backendu; po odblokowaniu zlecenia odpowiada `purchase.result
     { status: 'succeeded' }` bez potwierdzenia (przy błędzie: `failed` z `reason`).
   Zakupy anulowane, oczekujące i nieudane otrzymują odpowiedź `cancelled`, `pending`, `failed`.
7. **Kończy zakup po odblokowaniu.** Gdy potwierdzenie sprawdziła strona: po przyjściu `job.completed` dla
   zlecenia. Własny backend: gdy backend potwierdzi sukces. Błąd `duplicate_purchase` wskazuje zakup do zakończenia **i zwrotu**.
8. **Dostarcza.** Zapisuje `job.completed` idempotentnie według `jobId` i kopiuje pliki (linki wygasają po 30 dniach):
   kod dla [iOS](/pl/integrate/native-app/ios/#zapisanie-plików) i
   [Androida](/pl/integrate/native-app/android/#zapisanie-plików). Gdy link zawiedzie przed wygaśnięciem, należy otworzyć
   zlecenie ponownie, aby dostać świeże `job.completed`.
   Obsługuje `artifact.save` / `artifact.share`, jeśli je przyznano.
9. **Nawiguje.** Pokazuje `stepChanged.title` w nagłówku; dopóki strona zgłasza `canGoBack: true`, systemowy gest
   wstecz wysyła `back`; zamyka ekran po `close` i po krytycznym `error`.
10. **Udostępnia aparat i pliki.** Uprawnienie aparatu dla `https://snap4.id` i wybór plików z biblioteki zdjęć.
11. **Odzyskuje stan przy każdym uruchomieniu.** Odblokowuje zakupy, które sklep nadal przechowuje jako
    niezakończone (gdy oczekujący zakup rozstrzygnie się przy otwartej stronie, wysyła niezamówione
    `purchase.result`), i ponownie otwiera opłacone, niedostarczone zlecenia: strona wysyła wtedy znowu
    `job.completed`.

Punkty 6–11 chronią opłacone zdjęcie: dlaczego, wyjaśniają [zakupy w sklepie](/pl/set-up-payments/store-purchases/).

## Flutter i inne środowiska

Potrzebny jest WebView, który potrafi wstrzyknąć skrypt użytkownika na **starcie dokumentu** i udostępnić kanał
JavaScript do kodu natywnego (w Flutterze np. `flutter_inappwebview`). Shim należy zbudować z wywołaniem tego kanału
jako linią zależną od platformy, a wiadomości dostarczać przez `window.__snap4idHostDeliver(json)`. Wszystko inne z
powyższej listy pozostaje bez zmian.

:::tip[Następny krok]
Przewodnik [iOS](/pl/integrate/native-app/ios/) lub [Android](/pl/integrate/native-app/android/), a następnie
[konfiguracja sprawdzania zakupów](/pl/set-up-payments/snap4id-checks/).
:::
