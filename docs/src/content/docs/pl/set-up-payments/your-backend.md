---
title: "Państwo sprawdzają: własny backend"
description: Sprawdzanie zakupów we własnym backendzie - aplikacja wysyła potwierdzenie do Państwa serwera, który je sprawdza (opcjonalnie naszą biblioteką weryfikatora) i wywołuje nasze API odblokowania.
documents: [app-embed, partner-api, purchase-verifier]
sourceHash: '41bfe0ad7ca7'
sidebar:
  label: "Państwo sprawdzają: własny backend"
  order: 3
---

Zakupy sprawdzają Państwo we własnym backendzie, obok kont użytkowników i rejestru zakupów. Aplikacja wysyła
potwierdzenie do Państwa serwera; serwer weryfikuje je względem danych Państwa sklepu, a następnie prosi Snap4ID o
odblokowanie zlecenia wywołaniem naszego API odblokowania (Partner API) podpisanym Państwa kluczem Ed25519. Snap4ID nie widzi potwierdzenia, zanim zaakceptuje je Państwa backend. Nasza
biblioteka weryfikatora, `@snap4id-sdk/purchase-verifier`, wykonuje te same sprawdzenia co weryfikator Snap4ID, więc
nie trzeba samodzielnie pisać kryptografii potwierdzeń. Potwierdzenie nadal nigdy nie jest sprawdzane w aplikacji.

Bez kodu backendu, tylko sprawdzanie we własnej infrastrukturze? [Państwo sprawdzają: nasz serwer weryfikatora](/pl/set-up-payments/our-verifier-server/).

## 1. Klucze i wdrożenie

1. Należy wygenerować parę kluczy Ed25519; klucz prywatny przechowywać w menedżerze sekretów.

   ```sh
   openssl genpkey -algorithm ed25519 -out partner.pem
   openssl pkey -in partner.pem -pubout -out partner.pub.pem
   ```

2. `partner.pub.pem` (wyłącznie część publiczną) i identyfikatory produktów przekazać Snap4ID; w odpowiedzi
   otrzymają Państwo **identyfikator klucza**.
3. Opcjonalnie przekazać Snap4ID adres webhooka dla `job.paid` ([webhooki](/pl/set-up-payments/webhooks/)).
4. Snap4ID ustawia konfigurację partnera na „Państwo sprawdzają: własny backend”.

Rotacja: zarejestrować nowy klucz, przełączyć się na niego, a następnie poprosić Snap4ID o unieważnienie starego.

## 2. Strona aplikacji

React Native: należy dodać `onVerifyPurchase`; jego obecność informuje komponent, że zakupy sprawdza Państwa backend.

```ts
createSnap4IdClient({
  partnerId: 'your-partner-id',
  purchases: 'built-in', // or your own store code
  onVerifyPurchase: async (receipt, { jobId, paymentRef, price }) => {
    const res = await fetch('https://api.example.pl/snap4id/purchases', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await userToken()}` },
      body: JSON.stringify({ jobId, paymentRef, receipt, price }),
    });
    if (res.status === 409 && (await res.json()).error === 'already_paid') throw new AlreadyPaidError();
    if (!res.ok) throw new Error(`verify failed: ${res.status}`);
  },
  onCompleted,
});
```

Funkcja kończy się sukcesem po odblokowaniu zlecenia; w przeciwnym razie zgłasza błąd (zakup pozostaje niezakończony
i zostanie zweryfikowany ponownie później). Błąd z `code: 'already_paid'` (`AlreadyPaidError` z
`@snap4id-sdk/app-embed` lub błąd klienta Partner API) sprawia, że komponent zgłasza `duplicate_purchase` i kończy
zakup. Wywołanie jest ograniczone do 15 s.

Host natywny: to samo żądanie z kodu sklepu, a następnie `purchase.result { status: 'succeeded' }` bez potwierdzenia
([kontrakt hosta](/pl/integrate/native-app/)).

## 3. Strona backendu

```ts
import { createPartnerClient, isPartnerApiError } from '@snap4id-sdk/partner-api';
import { choosePrice, verifyReceipt } from '@snap4id-sdk/purchase-verifier';

const snap4id = createPartnerClient({
  baseUrl: 'https://snap4.id',
  partnerId: 'your-partner-id',
  keyId: process.env.SNAP4ID_KEY_ID!,
  privateKey: process.env.SNAP4ID_PARTNER_KEY_PEM!, // PKCS#8 PEM, checked at start-up
});

export async function handlePurchase({ jobId, paymentRef, receipt, price }) {
  // 1. Your user authentication: is this your user, and may they buy for this job?
  // 2. Store the purchase as pending (recovery), then verify offline: store signature, your app and product,
  //    the binding to paymentRef, the environment.
  const verified = await verifyReceipt(
    { receipt, payment_ref: paymentRef },
    { config: partnerConfig, policy: { deployment: 'production', acceptTestReceipts: false } },
  );
  if (!verified.ok) return { status: 400, error: verified.code };
  const { purchase } = verified;
  // 3. Unlock (idempotent per job + transaction; a repeat of a success answers 200 again).
  try {
    const { order_code } = await snap4id.unlock(jobId, {
      payment_ref: paymentRef,
      platform: purchase.platform,
      product_id: purchase.productId,
      transaction_id: purchase.transactionId,
      environment: purchase.environment,
      ...choosePrice(purchase.storePrice, price), // the signed store price wins over the app's
    });
    return { status: 200, orderCode: order_code };
  } catch (e) {
    if (isPartnerApiError(e, 'already_paid')) return { status: 409, error: 'already_paid' }; // refund this purchase
    throw e; // retryable codes: keep the purchase and retry later
  }
}
```

`partnerConfig` zawiera dane Państwa sklepu (bundle id / nazwa pakietu, identyfikatory produktów, publiczny klucz
licencyjny Play, akceptowane środowiska) w [formacie konfiguracji partnera](/pl/reference/purchase-verifier/#konfiguracja-partnera);
należy go zwalidować przy starcie przez `PartnerConfigSchema`. Kompletny backend z plikiem stanu, odzyskiwaniem i
webhookiem jest w repozytorium SDK: [`examples/partner-backend`](https://github.com/lradomski10m/snap4id-sdk/tree/main/examples/partner-backend).

## Błędy do obsłużenia

| `code` Partner API | Co zrobić |
| --- | --- |
| `already_paid` (409) | zlecenie opłacono inną transakcją: **zwrócić** ten zakup |
| `transaction_already_used` (409) | transakcja odblokowała inne zlecenie: nie dostarczać dla niej |
| `job_not_payable` (409) | zlecenie nie czeka na płatność w sklepie: nie pobierać opłaty |
| `payment_ref_mismatch`, `unknown_product`, `environment_not_allowed`, `invalid_request` (400) | poprawić dane wejściowe lub poprosić Snap4ID o aktualizację konfiguracji |
| `not_found` (404) | zły identyfikator zlecenia dla Państwa partnera |
| `unauthorized` (401) | identyfikator klucza, klucz, identyfikator partnera lub zegar; nigdy nie ponawiane |
| `server_error`, `timeout`, `network` | ponowienia wyczerpane: zachować zakup i ponowić później |

Wsparciu Snap4ID należy podać `error.requestId`. Wszystkie kody: [kody błędów](/pl/reference/errors/#partner-api);
kontrakt: [Partner API](/pl/reference/partner-api/).

## Odzyskiwanie

Zakup należy zapisać przed odblokowaniem. Okresowe zadanie powinno ponownie odblokowywać oczekujące zakupy
(`already_paid` oznacza zwrot) i przez `getJob(jobId)` kopiować pliki opłaconych zleceń do `expires_at`.

:::tip[Następny krok]
[Odbiór webhooka `job.paid`](/pl/set-up-payments/webhooks/) (opcjonalnie), a następnie
[testy backendu](/pl/test/your-backend/).
:::
