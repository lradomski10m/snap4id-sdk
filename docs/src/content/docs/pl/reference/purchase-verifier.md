---
title: Weryfikator zakupów
description: API HTTP weryfikatora wywoływane przez stronę, formaty konfiguracji partnera i klucza oraz eksporty biblioteki.
documents: [purchase-verifier]
sourceHash: '42aaff2c19f0'
sidebar:
  label: Weryfikator zakupów
  order: 5
---

Sprawdzenia potwierdzeń weryfikatora Snap4ID, opublikowane jako `@snap4id-sdk/purchase-verifier`: jako biblioteka
dla [własnego backendu](/pl/set-up-payments/your-backend/) i jako gotowy [serwer weryfikatora](/pl/set-up-payments/our-verifier-server/).
Weryfikator Snap4ID działa pod `https://snap4.id/verifier`. API HTTP wywołuje sama strona; Państwo wywołują je tylko przy
testowaniu własnego serwera weryfikatora.

## API HTTP

| Metoda | Ścieżka | |
| --- | --- | --- |
| `POST` | `/v1/receipts` (także `/verifier/v1/receipts`) | weryfikacja i odblokowanie |
| `GET` | `/v1/health` (także `/verifier/v1/health`) | `200 { "status": "ok", "deployment": "production" \| "test" }` |

### `POST /v1/receipts`

Wywoływane przez stronę z `Content-Type: application/json` i tokenem `X-Firebase-AppCheck`; najwyżej 64 KiB.

| Pole | Typ | Wymagane | Opis |
| --- | --- | --- | --- |
| `partner_id` | string | tak | Państwa identyfikator partnera |
| `job_id` | string (job id) | tak | Opłacane zlecenie |
| `payment_ref` | string (UUID v4) | tak | `paymentRef` z `purchase.request` |
| `receipt` | `Receipt` | tak | `app-store`, `play` (lub `fake` na wdrożeniu testowym) |
| `price` | `Money` | | Cena ze sklepu podana przez hosta (Google Play) |

```json
{
  "partner_id": "your-partner-id",
  "job_id": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42",
  "payment_ref": "3b241101-e2bb-4255-8caf-4136c566a962",
  "receipt": { "kind": "app-store", "jws": "eyJ…" },
  "price": { "amount_minor": 1999, "currency": "PLN" }
}
```

Sukces `200 { "status": "paid" }` (także przy powtórzeniu tej samej transakcji). Błędy `{ "error": { "code" } }`
(wszystkie kody również w [kodach błędów](/pl/reference/errors/#weryfikator-zakupów)):

| Status | Kod | Znaczenie |
| --- | --- | --- |
| 400 | `invalid_receipt` | podpis, łańcuch, aplikacja, stan albo odrzucone potwierdzenie testowe |
| 400 | `binding_mismatch` | potwierdzenie niepowiązane z `payment_ref` albo zlecenie innego partnera |
| 400 | `unknown_product` | produktu nie ma w konfiguracji partnera |
| 400 | `environment_not_allowed` | środowisko odrzucane w tym wdrożeniu |
| 400 | `payment_ref_mismatch` | referencja nie została wydana dla tego zlecenia |
| 400 | `invalid_request`, `unknown_partner` | błędna treść; brak konfiguracji partnera |
| 401 | `app_check_failed` | brak / nieprawidłowy token App Check (lub odmowa Państwa hooka uwierzytelniania) |
| 403 | `origin_not_allowed` | `Origin` spoza listy dozwolonych |
| 409 | `transaction_already_used` | transakcja odblokowała inne zlecenie |
| 409 | `already_paid` | opłacone inną transakcją: strona zgłasza `duplicate_purchase`; zwrócić |
| 409 | `job_not_payable` | zlecenie nie czeka na płatność w sklepie |
| 413 | `request_too_large` | treść powyżej 64 KiB |
| 500 | `internal_error` | nieczytelna konfiguracja lub klucz; ponawiane |
| 502 | `unlock_failed` | Snap4ID nieosiągalny; ponawiane |

Kolejność sprawdzeń: origin → ścieżka / metoda → uwierzytelnienie → rozmiar → treść → konfiguracja partnera →
potwierdzenie → klucz odblokowania → odblokowanie. CORS: dokładne dozwolone originy, `POST, GET`, nagłówki
`content-type, x-firebase-appcheck`, bez credentials.

## Konfiguracja partnera

Dane Państwa sklepu w jednym dokumencie JSON: `<partner_id>.config.json` na serwerze weryfikatora, `config` dla
`verifyReceipt` w Państwa backendzie. Gdy zakupy sprawdza Snap4ID, Snap4ID zapisuje go na podstawie
[przekazanych danych](/pl/set-up-payments/snap4id-checks/#co-przekazać-snap4id).

```json
{
  "partner_id": "your-partner-id",
  "apps": {
    "ios": { "bundle_id": "pl.example.app", "product_ids": ["pl.example.app.idphoto"] },
    "android": {
      "package_name": "pl.example.app",
      "product_ids": ["pl.example.app.idphoto"],
      "play_public_key": "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA…"
    }
  },
  "allowed_environments": ["production"],
  "sandbox_in_prod_until": "2026-12-15T00:00:00Z"
}
```

| Pole | Reguła |
| --- | --- |
| `partner_id` | `^[a-z0-9][a-z0-9-]{1,31}$` |
| `apps` | `ios` i / lub `android`, co najmniej jedno |
| `apps.ios.bundle_id`, `apps.android.package_name` | identyfikator aplikacji w odwrotnym zapisie DNS |
| `apps.*.product_ids` | niepuste, unikalne; wycofane identyfikatory zachować przez 30 dni |
| `apps.android.play_public_key` | publiczny klucz RSA w base64 z Play Console |
| `allowed_environments` | spośród `production`, `sandbox`, `xcode`, `test`; wdrożenia produkcyjne odrzucają `xcode` / `test` |
| `sandbox_in_prod_until` | opcjonalna data i czas ISO 8601; do tej chwili sandbox jest akceptowany na produkcji |

Każdy obiekt jest ścisły: nieznane pola unieważniają konfigurację. Schematy JSON są dostarczane w pakiecie w `schema/`.

Plik klucza `<partner_id>.key.json`: `{ "key_id": "<od Snap4ID>", "private_key_pem": "<PEM PKCS#8 Ed25519>" }`.

## Biblioteka

| Eksport | Przeznaczenie |
| --- | --- |
| `verifyReceipt(input, options)` | sprawdzenie offline: `{ ok: true, purchase }` lub `{ ok: false, code }` |
| `choosePrice(storePrice, hostPrice)` | pola ceny do odblokowania (podpisana cena ze sklepu ma pierwszeństwo) |
| `verifyAndUnlock(request, deps)` | odczyt konfiguracji, `verifyReceipt`, cena, odblokowanie w Partner API, mapowanie odpowiedzi |
| `createReceiptHandler(deps)` | niezależny od frameworka handler HTTP (ścieżki, CORS, hook uwierzytelniania, limit rozmiaru, logi) |
| `createMemoryConfigSource`, `createFileConfigSource`, `withCache` | źródła konfiguracji |
| `parseRuntimeConfig(env)` | polityka wdrożenia; odrzuca niebezpieczną konfigurację produkcyjną |
| `PartnerConfigSchema`, `UnlockKeyRecordSchema`, `VerificationRequestSchema` | formaty |
