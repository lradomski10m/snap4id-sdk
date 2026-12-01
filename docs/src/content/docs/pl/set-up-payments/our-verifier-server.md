---
title: "Państwo sprawdzają: nasz serwer weryfikatora"
description: Sprawdzanie zakupów przez wdrożenie naszego gotowego serwera weryfikatora - tylko konfiguracja, bez kodu; strona Snap4ID wysyła do niego potwierdzenia.
documents: [purchase-verifier]
sourceHash: 'a09296345445'
sidebar:
  label: "Państwo sprawdzają: nasz serwer weryfikatora"
  order: 2
---

Zakupy sprawdzają Państwo we własnej infrastrukturze bez pisania kodu: wystarczy wdrożyć i skonfigurować nasz gotowy
serwer weryfikatora. Wykonuje on dokładnie te same sprawdzenia co weryfikator Snap4ID, z danymi Państwa sklepu i
Państwa kluczem. Strona Snap4ID wysyła każde potwierdzenie do Państwa serwera. Serwer je weryfikuje, a następnie wysyła do Snap4ID
żądanie odblokowania dla referencji płatności zlecenia, podpisane Państwa kluczem Ed25519: Snap4ID ufa temu podpisowi,
nie potwierdzeniu. Jeśli potwierdzenia mają być sprawdzane w istniejącym backendzie, zob.
[Państwo sprawdzają: własny backend](/pl/set-up-payments/your-backend/).

| | Snap4ID sprawdza zakupy | Państwo sprawdzają: nasz serwer weryfikatora |
| --- | --- | --- |
| Dokąd strona wysyła potwierdzenie | `https://snap4.id/verifier` | `https://<Państwa host>/verifier` |
| Dane sklepu | przekazane Snap4ID | pliki konfiguracji na Państwa serwerze |
| Podpisuje żądanie odblokowania | weryfikator, kluczem przechowywanym przez Snap4ID dla Państwa identyfikatora partnera | Państwa serwer, Państwa kluczem Ed25519 (część publiczna zarejestrowana w Snap4ID) |
| Uwierzytelnienie strony | App Check (Snap4ID) | App Check względem projektu Snap4ID lub własny hook |

Aplikację konfiguruje się dokładnie tak jak przy sprawdzaniu przez Snap4ID (bez `onVerifyPurchase`; host natywny
wysyła potwierdzenie w `purchase.result`): zmienia się tylko adres, na który strona je wysyła. Potwierdzenie nadal
nigdy nie jest sprawdzane w aplikacji.

## Uruchomienie

Serwer znajduje się w repozytorium SDK w [`examples/purchase-verifier-self-host`](https://github.com/lradomski10m/snap4id-sdk/tree/main/examples/purchase-verifier-self-host) (`package.json`, `server.mjs`,
`Dockerfile`) i jest zbudowany na `createReceiptHandler` z `@snap4id-sdk/purchase-verifier`. Node 22:

```sh
npm install                           # @snap4id-sdk/purchase-verifier i firebase-admin z npm
export PURCHASE_VERIFIER_PARTNERS_DIR=/secrets/partners
export PURCHASE_VERIFIER_API_BASE_URL=https://snap4.id
export PURCHASE_VERIFIER_ALLOWED_ORIGINS=https://snap4.id
export PURCHASE_VERIFIER_APP_CHECK_PROJECT_ID=<given by Snap4ID>
node server.mjs                       # PORT, default 8080
curl -s localhost:8080/v1/health      # {"status":"ok","deployment":"production"}
```

Na platformie kontenerowej: zbudować `Dockerfile`, zamontować katalog partnera z magazynu sekretów pod
`/secrets/partners`, zezwolić na wywołania bez uwierzytelnienia (weryfikator sam uwierzytelnia stronę), a TLS
zakończyć przed serwerem. Domyślnie `PURCHASE_VERIFIER_DEPLOYMENT=production`; `test` (z
`PURCHASE_VERIFIER_ACCEPT_TEST_RECEIPTS=true`) akceptuje też potwierdzenia testowe i służy wyłącznie do rozwoju.

## Pliki konfiguracji

Dla każdego identyfikatora partnera w `PURCHASE_VERIFIER_PARTNERS_DIR`: `<partner_id>.config.json` (dane Państwa
sklepu, [format](/pl/reference/purchase-verifier/#konfiguracja-partnera)) oraz `<partner_id>.key.json` (`{ "key_id",
"private_key_pem" }`, tryb `0600`). Pliki są odczytywane ponownie mniej więcej co minutę i natychmiast po odrzuceniu
klucza przez Snap4ID, więc rotacja nie wymaga restartu.

- **Wycofane identyfikatory produktów** należy zachować przez 30 dni: ponowienie już odblokowanego zakupu jest
  najpierw weryfikowane.
- **Sandbox na produkcji** jest odrzucany, chyba że `sandbox_in_prod_until` to data w przyszłości (App Review);
  `xcode` i `test` są na produkcji zawsze odrzucane.

## Klucz odblokowania

```sh
openssl genpkey -algorithm ed25519 -out verifier.pem
openssl pkey -in verifier.pem -pubout -out verifier.pub.pem
```

`verifier.pub.pem` należy przekazać Snap4ID; w odpowiedzi otrzymają Państwo `key_id`. Klucz prywatny nigdy nie
opuszcza Państwa hosta i nigdy nie trafia do logów.

## CORS i uwierzytelnianie

- `PURCHASE_VERIFIER_ALLOWED_ORIGINS` wymienia dokładnie originy strony; bez symboli wieloznacznych i bez credentials.
- Domyślne uwierzytelnianie weryfikuje token `X-Firebase-AppCheck` względem projektu Snap4ID (application default
  credentials). Dla własnego schematu: `createSelfHostedServer(env, { authenticate })`: hook otrzymuje
  `{ method, path, headers }` i zwraca `{ ok: true }` lub `{ ok: false, code: 'app_check_failed' }`.

## Wskazanie serwera Snap4ID

Należy przekazać Snap4ID publiczny adres serwera; adres weryfikatora w konfiguracji partnera staje się
`https://<Państwa host>/verifier` (serwer odpowiada zarówno na `/v1/…`, jak i `/verifier/v1/…`). Sprawdzenie: zakup
testowy odblokowuje zlecenie. API HTTP: [dokumentacja weryfikatora zakupów](/pl/reference/purchase-verifier/).

:::tip[Następny krok]
[Testy konfiguracji](/pl/test/your-backend/).
:::
