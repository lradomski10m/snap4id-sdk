// Polish text of the generated reference pages (read by generate-reference.mjs). Same keys as messages.mjs and
// errors.mjs; examples and code come from the English entries. A missing Polish text fails the generator.

export const MESSAGE_DOCS_PL = {
  // --- strona → host -------------------------------------------------------------------------------------------
  'page-to-host/hello': {
    summary:
      'Zawsze pierwsza wiadomość. Strona przedstawia się i podaje tryb zaufania zapisany dla Państwa w Snap4ID; należy odpowiedzieć [`hello` hosta](#hello-1) w czasie handshake’u, inaczej strona pokaże `handshake_timeout`.',
    badges: ['Strona → host', 'Zawsze pierwsza', 'Odpowiedź: <code>hello</code> hosta'],
    fields: {
      protocolVersion: 'Wersja protokołu strony (`1.0`). Ta sama wersja major ⇒ zgodność.',
      page: 'Do czego otwarto stronę.',
      'page.partnerId': 'Państwa identyfikator partnera, z adresu URL.',
      'page.jobId': 'Ustawione, gdy stronę otwarto, aby wznowić zlecenie (`/embed/{partnerId}/job/{jobId}`).',
      trustMode:
        '`verifier` (potwierdzenie sprawdza weryfikator: Snap4ID lub Państwa serwer weryfikatora) lub `backend` (sprawdza i odblokowuje Państwa własny backend). Należy sprawdzić zgodność z aplikacją; brak, gdy konfiguracja jest niedostępna (wtedy następuje `embed_unavailable`).',
      productIds:
        'Produkt sprzedawany przez stronę: Państwa produkt zakupu w aplikacji, jeden identyfikator na sklep, tak jak przekazali go Państwo Snap4ID przy wdrożeniu. Należy sprawdzić cenę identyfikatora dla swojego sklepu i odpowiedzieć [`price.result`](#priceresult) po swoim `hello`. Brak, gdy konfiguracja jest niedostępna.',
      'productIds.ios': 'Identyfikator produktu w App Store.',
      'productIds.android': 'Identyfikator produktu w Google Play.',
    },
  },
  'page-to-host/job.created': {
    summary:
      'Powstało nowe zlecenie. Identyfikator warto zapisać, aby móc później ponownie otworzyć zlecenie (`/embed/{partnerId}/job/{jobId}`).',
    badges: ['Strona → host', 'Bez odpowiedzi'],
    fields: { jobId: 'Identyfikator nowego zlecenia.' },
  },
  'page-to-host/purchase.request': {
    summary:
      'Użytkownik nacisnął przycisk zamówienia. Należy kupić `productId` w sklepie **powiązany z `paymentRef`** i odpowiedzieć jednym [`purchase.result`](#purchaseresult) z `replyTo` = `id` tej wiadomości. Jedno żądanie na `paymentRef`.',
    badges: ['Strona → host', 'Odpowiedź: <code>purchase.result</code>'],
    fields: {
      jobId: 'Opłacane zlecenie.',
      productId: 'Produkt sklepowy do kupienia (jeden z identyfikatorów produktów zapisanych dla Państwa w Snap4ID).',
      paymentRef: 'Nowy dla każdego żądania. Wiąże zakup w sklepie z tym zleceniem.',
      storeBinding: 'Co przekazać do zakupu w sklepie; oba pola są równe `paymentRef`.',
      'storeBinding.appAccountToken': 'App Store: przekazać jako opcję zakupu `appAccountToken`.',
      'storeBinding.obfuscatedProfileId':
        'Google Play: przekazać jako `obfuscatedProfileId` w parametrach billing flow.',
    },
    notes:
      'Potwierdzenie zakupu niepowiązane z `paymentRef` jest odrzucane (`binding_mismatch`). Zakup musi pozostać **niezakończony** do odblokowania zlecenia: zob. [zakupy w sklepie](/pl/set-up-payments/store-purchases/#zakończenie-po-odblokowaniu).',
  },
  'page-to-host/job.completed': {
    summary:
      'Zlecenie jest opłacone i każdy plik ma link. Wysyłane raz na załadowanie strony i ponownie przy każdym otwarciu opłaconego zlecenia, dlatego należy je zapisywać **idempotentnie według `jobId`** i kopiować pliki: linki wygasają razem ze zleceniem.',
    badges: ['Strona → host', 'Co najmniej raz', 'Dowód odblokowania'],
    fields: {
      jobId: 'Opłacone zlecenie.',
      orderCode: 'Sześcioznakowy kod zamówienia; widoczny dla użytkownika i podawany wsparciu.',
      artifacts:
        'Wszystkie pliki wynikowe, niezależnie od tego, co pokazuje ekran końcowy. Czym są: [odbiór plików](/pl/how-it-works/receiving-files/).',
      'artifacts[].code': 'Stały kod pliku (np. główne zdjęcie, arkusz do druku, przezroczysty PNG).',
      'artifacts[].title': 'Tytuł w języku sesji.',
      'artifacts[].mimeType': '`image/jpeg`, `image/png` lub `application/pdf`.',
      'artifacts[].filename': 'Bezpieczna nazwa pliku do zapisu.',
      'artifacts[].url':
        'Podpisany, ograniczony czasowo adres HTTPS do pobrania pliku, zwykle w `storage.googleapis.com`. Należy traktować go jako nieprzejrzysty: nie parsować, nie przepisywać i nie zakładać hosta.',
      'artifacts[].expiresAt': 'Kiedy wygasa link (i zlecenie): 30 dni od utworzenia.',
    },
  },
  'page-to-host/artifact.save': {
    summary:
      'Użytkownik nacisnął „Zapisz” przy pliku. Wysyłane tylko, gdy `hello` hosta przyznało `capabilities.save`.',
    badges: ['Strona → host', 'Wymaga <code>capabilities.save</code>'],
    fields: { jobId: 'Zlecenie.', code: '`code` pliku z `job.completed`.' },
  },
  'page-to-host/artifact.share': {
    summary:
      'Użytkownik nacisnął „Udostępnij” przy pliku. Wysyłane tylko, gdy `hello` hosta przyznało `capabilities.share`.',
    badges: ['Strona → host', 'Wymaga <code>capabilities.share</code>'],
    fields: { jobId: 'Zlecenie.', code: '`code` pliku z `job.completed`.' },
  },
  'page-to-host/stepChanged': {
    summary:
      'Proces przeszedł do innego kroku. `title` należy pokazać we własnym nagłówku (strona nie ma własnej ramki).',
    badges: ['Strona → host', 'Bez odpowiedzi'],
    fields: {
      step: 'Bieżący krok.',
      title: 'Tytuł do nagłówka, w języku sesji (do nadpisania dla `capture` i `done`).',
    },
  },
  'page-to-host/canGoBack': {
    summary:
      'Czy strona może się cofnąć. Dopóki `true`, systemowy gest wstecz powinien wysyłać [`back`](#back) zamiast zamykać ekran.',
    badges: ['Strona → host', 'Bez odpowiedzi'],
    fields: { canGoBack: 'Strona ma krok, do którego można wrócić.' },
  },
  'page-to-host/close': {
    summary:
      'Użytkownik skończył („Wróć” na ekranie końcowym lub koniec ekranu końcowego `none`). Należy zamknąć ekran procesu.',
    badges: ['Strona → host', 'Bez odpowiedzi'],
    fields: {},
  },
  'page-to-host/error': {
    summary:
      'Coś poszło nie tak na stronie. Kod krytyczny kończy sesję; należy zamknąć ekran. Kody i działania: [kody błędów](/pl/reference/errors/).',
    badges: ['Strona → host', 'Bez odpowiedzi'],
    fields: {
      code: 'Jeden z [kodów błędów mostka](/pl/reference/errors/#wiadomość-mostka-error).',
      fatal: 'Stałe dla kodu. `true` kończy sesję.',
      message: 'Wyłącznie do logów; nigdy nie pokazywać użytkownikowi.',
      paymentRef: 'Tylko przy `duplicate_purchase`: zakup do zwrotu.',
    },
  },

  // --- host → strona -------------------------------------------------------------------------------------------
  'host-to-page/hello': {
    summary:
      'Odpowiedź na `hello` strony, z `replyTo` = `id` tamtej wiadomości. Mówi stronie, czym jest i co potrafi Państwa aplikacja, jaką zgodę wyraził użytkownik, oraz zawiera opcjonalne nadpisania wyglądu.',
    badges: ['Host → strona', 'Odpowiedź na <code>hello</code> strony'],
    fields: {
      protocolVersion: 'Państwa wersja protokołu: `1.0`.',
      platform: '`ios` lub `android`; `test` tylko z testowym sklepem (akceptowane wyłącznie przez wdrożenia testowe).',
      appVersion: 'Wersja aplikacji, dla wsparcia.',
      consent: 'Zgoda użytkownika na analitykę. Brak ⇒ analityka wyłączona.',
      'consent.statistics': '`true` tylko wtedy, gdy użytkownik zgodził się na statystyki w Państwa aplikacji.',
      'consent.marketing': 'Ignorowane: Snap4ID nigdy nie używa marketingu na osadzonych stronach.',
      capabilities: 'Co może oferować ekran końcowy. Brak ⇒ oba `false`.',
      'capabilities.save': 'Pokazuj przyciski „Zapisz” (obsługa `artifact.save` po Państwa stronie).',
      'capabilities.share': 'Pokazuj przyciski „Udostępnij” (obsługa `artifact.share` po Państwa stronie).',
      doneScreen:
        'Nadpisanie ekranu końcowego: wszystkie pliki (`all`), tylko zdjęcie (`photo`) lub nic (`none`, pliki pokazuje Państwa aplikacja).',
      theme: 'Nadpisania tokenów motywu, zob. [motyw](/pl/customize/theme/). Błędny kształt jest ignorowany.',
      copy: 'Nadpisania tekstów: identyfikator tekstu → `{ locale: tekst }`. Identyfikatory i limity: [teksty](/pl/customize/texts/). Błędne wpisy są pomijane pojedynczo.',
    },
  },
  'host-to-page/price.result': {
    summary:
      'Cena ze sklepu produktu, który strona wskazała w swoim `hello` (`productIds`), dla Państwa sklepu, aby strona pokazała ją na przycisku zamówienia. Wysłać po swoim `hello`, z `replyTo` = `id` `hello` strony: nigdy nie wstrzymywać `hello` na czas zapytania do sklepu. Brak ceny (brak identyfikatora dla Państwa sklepu, sklep go nie zna, błąd sklepu) ⇒ wysłać `products: {}`; strona nie pokaże wtedy ceny.',
    badges: ['Host → strona', 'Odpowiedź na <code>hello</code> strony, po Państwa <code>hello</code>'],
    fields: {
      products: 'Cena według sprawdzonego identyfikatora produktu (tego dla Państwa sklepu); pusta, gdy ceny brak.',
      'products.*.amount_minor': 'Cena w jednostkach podrzędnych (groszach).',
      'products.*.currency': 'Kod ISO 4217, wielkimi literami.',
      'products.*.display_price': 'Zlokalizowana cena ze sklepu, pokazywana bez zmian.',
    },
  },
  'host-to-page/purchase.result': {
    summary:
      'Wynik `purchase.request` (`replyTo` = jego `id`). Bez `replyTo` jest to wynik **niezamówiony** dla otwartego zlecenia: zakup rozstrzygnięty później, np. zatwierdzone „Zapytaj o zakup”.',
    badges: ['Host → strona', 'Odpowiedź na <code>purchase.request</code> lub niezamówiona'],
    fields: {
      jobId: 'Zlecenie z żądania.',
      paymentRef: '`paymentRef` z żądania.',
      status:
        '`succeeded` (kupione), `pending` (czeka na zatwierdzenie), `cancelled` (anulowane przez użytkownika), `failed` (zob. `reason`), `busy` (trwa inny zakup).',
      receipt:
        'Tryb zaufania `verifier`: potwierdzenie ze sklepu, wymagane przy `succeeded`. Tryb zaufania `backend`: pominąć; `succeeded` wysłać dopiero po odblokowaniu zlecenia przez backend.',
      reason: 'Przyczyna niepowodzenia, do logów.',
      price: 'Pobrana cena ze sklepu, jeśli znana (potwierdzenia Google Play nie zawierają ceny).',
      'price.amount_minor': 'Jednostki podrzędne.',
      'price.currency': 'ISO 4217, wielkimi literami.',
    },
  },
  'host-to-page/back': {
    summary: 'Użytkownik wykonał systemowy gest wstecz, gdy strona zgłaszała `canGoBack: true`.',
    badges: ['Host → strona', 'Bez odpowiedzi'],
    fields: {},
  },
  'host-to-page/consent.changed': {
    summary: 'Użytkownik zmienił w trakcie sesji swój wybór dotyczący analityki.',
    badges: ['Host → strona', 'Bez odpowiedzi'],
    fields: {
      consent: 'Nowa zgoda.',
      'consent.statistics': '`true` tylko wtedy, gdy użytkownik zgodził się na statystyki.',
      'consent.marketing': 'Ignorowane.',
    },
  },
  'host-to-page/error': {
    summary: 'Host informuje stronę o problemie z protokołem. W tym kierunku dozwolone są tylko dwa kody.',
    badges: ['Host → strona', 'Bez odpowiedzi'],
    fields: {
      code: '`invalid_message` (wiadomość strony nie przeszła walidacji i oczekiwała odpowiedzi) lub `unsupported_protocol`.',
      fatal: '`true` dla `unsupported_protocol`, `false` dla `invalid_message`.',
      message: 'Wyłącznie do logów.',
    },
  },

  // --- potwierdzenia zakupu ------------------------------------------------------------------------------------
  'receipts/app-store': {
    summary: 'StoreKit 2: podpisana transakcja (`VerificationResult.jwsRepresentation`).',
    fields: { kind: 'Zawsze `app-store`.', jws: 'Kompaktowy JWS transakcji, w postaci zwróconej przez StoreKit.' },
  },
  'receipts/play': {
    summary: 'Google Play Billing: dane zakupu i ich podpis, bez zmian.',
    fields: {
      kind: 'Zawsze `play`.',
      originalJson: '`Purchase.getOriginalJson()`, w postaci zwróconej.',
      signature: '`Purchase.getSignature()`, base64.',
    },
  },
  'receipts/fake': {
    summary: 'Z testowego sklepu SDK, do testów. Odrzucane przez produkcję; akceptowane tylko przez wdrożenia testowe.',
    fields: {
      kind: 'Zawsze `fake`.',
      testOnly: 'Zawsze `true`.',
      transactionId: 'Testowy identyfikator transakcji.',
      productId: 'Kupiony produkt.',
      accountToken: '`paymentRef`, z którym powiązano zakup.',
      purchasedAt: 'Kiedy „kupiono”.',
    },
  },
};

export const WEB_MESSAGE_DOCS_PL = {
  'web/frames/ready': {
    summary: 'Strona w ramce nasłuchuje. Wysyła to do okna nadrzędnego po każdym załadowaniu.',
    badges: ['Strona → skrypt', 'Zwykły obiekt'],
    fields: { snap4id: 'Typ ramki.', v: 'Wersja handshake’u.' },
  },
  'web/frames/connect': {
    summary:
      'Odpowiedź skryptu na każde `ready`, wysyłana wyłącznie do originu Snap4ID. Strona dowiaduje się z niej, który serwis ją osadza, i zaczyna się wymiana wiadomości.',
    badges: ['Skrypt → strona', 'Zwykły obiekt'],
    fields: { snap4id: 'Typ ramki.', v: 'Wersja handshake’u.' },
  },
  'web/frames/refused': {
    summary: 'Strona pozostaje zamknięta przy tym załadowaniu. Skrypt przekazuje przyczynę do `onError`.',
    badges: ['Strona → skrypt', 'Zwykły obiekt'],
    fields: {
      snap4id: 'Typ ramki.',
      v: 'Wersja handshake’u.',
      reason: 'Jeden z [kodów błędów skryptu](/pl/integrate/web/reference/#błędy).',
    },
  },
  'web/page-to-host/hello': {
    summary: 'Pierwsza wiadomość po `connect`. Strona przedstawia się i podaje, kto odblokowuje zdjęcie.',
    badges: ['Strona → skrypt', 'Zawsze pierwsza', 'Odpowiedź: <code>hello</code>'],
    fields: {
      protocolVersion: 'Wersja protokołu strony (`1.0`). Ta sama wersja major ⇒ zgodność.',
      page: 'Do czego otwarto stronę.',
      'page.partnerId': 'Państwa identyfikator partnera.',
      'page.jobId': 'Ustawione, gdy stronę otwarto, aby dokończyć zlecenie.',
      payment:
        '`partner`: zdjęcie odblokowują Państwo, więc skrypt potrzebuje adresu lub funkcji odblokowania (bez nich `unlock_not_configured`). `snap4id`: użytkownik płaci w oknie.',
    },
  },
  'web/page-to-host/purchase.request': {
    summary:
      'Użytkownik nacisnął przycisk zamówienia, a odblokowują Państwo. Skrypt [wywołuje Państwa endpoint](/pl/integrate/web/your-backend/) z tymi dwiema wartościami i odpowiada `purchase.result`. W serwisie internetowym nie ma produktu ani sklepu.',
    badges: ['Strona → skrypt', 'Odpowiedź: <code>purchase.result</code>'],
    fields: {
      jobId: 'Zlecenie do odblokowania.',
      paymentRef: 'Nowy dla każdego żądania. Backend wysyła go razem z odblokowaniem.',
    },
  },
  'web/host-to-page/hello': {
    summary: 'Odpowiedź skryptu na `hello` strony, z `replyTo` = jego `id`.',
    badges: ['Skrypt → strona', 'Odpowiedź na <code>hello</code> strony'],
    fields: {
      protocolVersion: 'Wersja protokołu skryptu: `1.0`.',
      platform: 'Zawsze `web`.',
      appVersion: 'Wersja skryptu, dla wsparcia.',
      display: 'Jak strona jest osadzona w serwisie: w oknie (`modal`) czy w treści strony (`inline`).',
      consent: 'Zgoda użytkownika na analitykę. Brak ⇒ analityka wyłączona.',
      'consent.statistics': 'Opcja `consent.statistics`.',
      'consent.marketing': 'Ignorowane: Snap4ID nigdy nie używa marketingu na osadzonych stronach.',
      theme: 'Opcja `theme`, zob. [motyw](/pl/customize/theme/). Zły kształt jest ignorowany.',
      copy: 'Opcja `copy`: identyfikator tekstu → `{ język: tekst }`, zob. [teksty](/pl/customize/texts/).',
    },
  },
  'web/host-to-page/purchase.result': {
    summary:
      'Odpowiedź Państwa endpointu, z `replyTo` = `id` żądania. Decyduje tylko o tym, jaki ekran zobaczy użytkownik: zdjęcia odblokowuje podpisane wywołanie z Państwa backendu.',
    badges: ['Skrypt → strona', 'Odpowiedź na <code>purchase.request</code>'],
    fields: {
      jobId: 'Zlecenie z żądania.',
      paymentRef: '`paymentRef` z żądania.',
      status: '`succeeded` (`unlocked`), `pending` (czeka na zatwierdzenie), `failed` (zob. `reason`).',
      reason: 'Tylko przy `failed`: `not_entitled` (`denied`) lub `unlock_unavailable` (brak użytecznej odpowiedzi).',
    },
  },
};

export const FORMATS_PL = {
  'job id': 'Opcjonalna dwuliterowa strefa, myślnik, następnie UUID małymi literami.',
  'payment ref': 'UUID w wersji 4, małymi literami.',
  'protocol version': '`major.minor`.',
  'file name': 'Litery, cyfry, `_`, `.` i `-`; nie same kropki.',
  currency: 'ISO 4217, wielkimi literami.',
  'compact JWS': 'Trzy części base64url połączone kropkami.',
  base64: 'Standardowe base64 z dopełnieniem.',
};

export const ERRORS_PL = {
  ERROR_NOTES: {
    embed_unavailable: {
      meaning:
        'Konfiguracja osadzania partnera nie istnieje, jest wyłączona lub nieprawidłowa (nieznany identyfikator, nieobsługiwany język lub dokument). Wysyłane zaraz po `hello` strony, które wtedy nie ma `trustMode`.',
      action: 'Sprawdzić identyfikator partnera; poprosić Snap4ID o włączenie osadzania.',
    },
    handshake_timeout: {
      meaning: 'Host nie odpowiedział na `hello` strony.',
      action:
        'Skrypt pośredniczący nie został wstrzyknięty na starcie dokumentu albo wiadomości strony nie trafiają do kodu.',
    },
    unsupported_protocol: {
      meaning: '`v` koperty jest różne od 1 albo druga strona używa innej wersji major protokołu.',
      action: 'Zaktualizować SDK (lub natywnego hosta) do bieżącego protokołu.',
    },
    job_not_found: {
      meaning: 'Wznawiane zlecenie jest nieznane lub należy do innego partnera.',
      action: 'Usunąć zlecenie z listy.',
    },
    processing_failed: {
      meaning: 'Nie udało się przetworzyć zdjęcia.',
      action: 'Nic: użytkownik może zacząć od nowa na stronie i nic nie zostało pobrane.',
    },
    unlock_rejected: {
      meaning:
        'Zakup odrzucono ostatecznie (nieprawidłowe potwierdzenie, zły produkt lub środowisko, transakcja już użyta).',
      action: 'Nie dostarczać; sprawdzić konfigurację sklepu i dane sklepu zapisane w Snap4ID.',
    },
    duplicate_purchase: {
      meaning: 'Zlecenie zostało już opłacone inną transakcją. Zawiera `paymentRef`.',
      action: '**Zwrócić** ten zakup. Komponent zgłasza go do `onError` z `jobId` i `transactionId`.',
    },
    artifacts_unavailable: {
      meaning: 'Pliki nadal nie były gotowe 30 s po płatności.',
      action: 'Nic: strona czeka dalej i dostarczy je, gdy będą gotowe.',
    },
    maintenance: {
      meaning: 'Snap4ID jest chwilowo w trakcie prac serwisowych.',
      action: 'Poprosić użytkownika o ponowną próbę później.',
    },
    invalid_message: {
      meaning: 'Odpowiedź na wiadomość, która nie przeszła walidacji, a oczekiwała odpowiedzi.',
      action: 'Błąd po stronie nadawcy: zapisać w logu z typem wiadomości.',
    },
  },
  COMPONENT_ERROR_NOTES: {
    trust_mode_mismatch: {
      meaning:
        'Ustawiono `onVerifyPurchase` (sprawdza Państwa własny backend), a konfiguracja przewiduje sprawdzanie przez stronę (Snap4ID lub Państwa serwer weryfikatora), lub odwrotnie (strona podaje tryb zaufania w `hello`).',
      action: 'Dopasować aplikację do konfiguracji: [wybór konfiguracji aplikacji](/pl/choose-your-setup/).',
    },
    origin_rejected: {
      meaning: 'Proces miał otworzyć adres spoza polityki originów.',
      action:
        'W buildach produkcyjnych nie ustawiać `origin`; w trakcie rozwoju używać `127.0.0.1`, `10.0.2.2` lub adresu w sieci LAN.',
    },
    configuration_invalid: {
      meaning: 'Konfiguracja klienta jest nieprawidłowa; komunikat wskazuje pole.',
      action: 'Poprawić konfigurację.',
    },
    save_failed: { meaning: 'Zapis pliku się nie powiódł (uprawnienia, pamięć).', action: 'Pokazać własny komunikat.' },
    share_failed: { meaning: 'Udostępnienie pliku się nie powiodło.', action: 'Pokazać własny komunikat.' },
    purchase_callback_failed: {
      meaning: 'Państwa `onPurchaseRequest`, `onConfirmPurchase` lub `onVerifyPurchase` zgłosiło wyjątek.',
      action: 'Poprawić callback. Wyjątek w żądaniu zakupu liczy się jako niepowodzenie; pozostałe dwa są ponawiane.',
    },
    orphan_purchase: {
      meaning:
        'Niezakończony zakup w sklepie bez zapisu w komponencie (np. wyczyszczono dane aplikacji). Pozostaje niezakończony.',
      action: 'Sprawdzić go w konsoli sklepu; zwrócić, jeśli nie dostarczono dla niego zlecenia.',
    },
    storage_corrupt: {
      meaning: 'Jeden z zapisów komponentu był nieczytelny i został odłożony.',
      action: 'Zgłosić wsparciu Snap4ID z identyfikatorem zlecenia.',
    },
    price_unavailable: {
      meaning:
        'Strona zapytała o cenę Państwa produktu ze sklepu, a komponent jej nie ma (`message` podaje identyfikator produktu i platformę): brak identyfikatora dla tego sklepu, sklep go nie zna albo błąd sklepu. Strona nie pokazuje ceny; zakup nadal działa.',
      action:
        'Sprawdzić, czy identyfikator przekazany Snap4ID dla tego sklepu odpowiada produktowi w sklepie (i że jest aktywny / jest w pliku StoreKit); przy własnym kodzie sklepu zaimplementować `getPrice`.',
    },
  },
  VERIFIER_NOTES: {
    invalid_receipt:
      'Podpis, łańcuch certyfikatów, aplikacja, stan zakupu albo potwierdzenie testowe tam, gdzie nie jest akceptowane.',
    binding_mismatch: 'Potwierdzenie nie jest powiązane z `payment_ref` albo zlecenie nie należy do Państwa.',
    unknown_product: 'Identyfikatora produktu nie ma wśród produktów zapisanych dla Państwa w Snap4ID.',
    environment_not_allowed: 'Środowisko sklepu jest tu odrzucane (np. sandbox na produkcji bez okna na App Review).',
    payment_ref_mismatch: '`payment_ref` nie został wydany dla tego zlecenia.',
    invalid_request: 'Treść żądania jest niepoprawna.',
    unknown_partner: 'Brak konfiguracji dla tego identyfikatora partnera.',
    app_check_failed: 'Strona nie potwierdziła, że jest prawdziwą stroną Snap4ID.',
    origin_not_allowed: 'Żądanie pochodzi z niedozwolonego originu.',
    not_found: 'Nieznana ścieżka.',
    method_not_allowed: 'Niewłaściwa metoda HTTP dla ścieżki.',
    transaction_already_used: 'Transakcja odblokowała już inne zlecenie. Nie dostarczać dla niej.',
    already_paid: 'Zlecenie opłacono inną transakcją: strona zgłasza `duplicate_purchase`. Ten zakup należy zwrócić.',
    job_not_payable: 'Zlecenie nie czeka na płatność w sklepie.',
    request_too_large: 'Treść przekracza 64 KiB.',
    internal_error: 'Nieczytelna konfiguracja lub klucz po stronie weryfikatora.',
    unlock_failed: 'Nie udało się połączyć ze Snap4ID, aby odblokować zlecenie.',
  },
  PARTNER_API_NOTES: {
    invalid_request: 'Poprawić treść żądania (klient waliduje ją przed wysłaniem).',
    payment_ref_mismatch:
      '`payment_ref` nie został wydany dla tego zlecenia: wysłać wartość z tego samego `purchase.request`.',
    invalid_platform:
      '`platform` nie pasuje do zlecenia: platforma sklepu dla zdjęcia z aplikacji, `web` dla zdjęcia zrobionego na Państwa stronie.',
    unknown_product: 'Przekazać Snap4ID nowy identyfikator produktu (wycofane pozostawić na liście przez 30 dni).',
    environment_not_allowed: 'Złe środowisko sklepu dla tego wdrożenia albo niezgodne `platform` i `environment`.',
    unauthorized:
      'Identyfikator klucza, klucz, identyfikator partnera lub różnica zegarów (ponad 5 minut). Nigdy nie ponawiane.',
    not_found: 'Zły identyfikator zlecenia albo nie Państwa zlecenie.',
    transaction_already_used:
      'Transakcja odblokowała inne zlecenie: nie dostarczać dla niej. Kredyty z serwisu internetowego: najpierw odczekać sekundę i spróbować jeszcze raz, bo dopiero co zwolniony kredyt może przez chwilę dostawać tę odpowiedź.',
    already_paid:
      'Zlecenie opłacono inną transakcją. Aplikacje: **zwrócić** ten zakup. Serwisy internetowe: kredyt nie został zużyty i można go użyć do innego zdjęcia.',
    job_not_payable: 'Zlecenie nie czeka na płatność w sklepie: nie pobierać opłaty.',
    server_error: 'Snap4ID odpowiedział `5XX` mimo ponowień klienta: zachować zakup i ponowić później.',
    timeout: 'Brak odpowiedzi w czasie mimo ponowień: zachować zakup i ponowić później.',
    network: 'Snap4ID nieosiągalny mimo ponowień: zachować zakup i ponowić później.',
    aborted: 'Wywołanie anulował Państwa `AbortSignal`.',
    invalid_response: 'Odpowiedź niezgodna z kontraktem: zgłosić z `requestId`.',
    unexpected_response: 'Para status / kod spoza kontraktu: zgłosić z `requestId`.',
    invalid_argument: 'Klienta wywołano z nieprawidłowymi argumentami (sprawdzane przed wysłaniem).',
  },
};
