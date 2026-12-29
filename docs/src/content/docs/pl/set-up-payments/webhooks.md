---
title: Odbiór webhooka job.paid
description: Odbiór podpisanego zdarzenia job.paid w backendzie, weryfikacja na surowej treści i deduplikacja.
documents: [partner-api]
sourceHash: '49d1a8297e65'
sidebar:
  label: Webhooki
---

Gdy Państwa zdjęcie zostanie opłacone, w aplikacji lub w serwisie, Snap4ID może wysłać na adres webhooka `POST` z
podpisanym zdarzeniem `job.paid`. Jest to opcjonalne. Służy do rejestrowania płatności na serwerze i do
[skopiowania plików](/pl/backend/#skopiowanie-plików). Adres należy podać Snap4ID przy
[nadaniu identyfikatora partnera](/pl/go-live/onboarding/).

```json
{
  "event_id": "3b494732-257b-5290-bd93-33a64be78a6f",
  "type": "job.paid",
  "job_id": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42",
  "order_code": "7K3M9Q",
  "paid_at": "2026-11-24T12:00:00.000Z",
  "payment": "partner",
  "payment_ref": "3b241101-e2bb-4255-8caf-4136c566a962"
}
```

- `payment` mówi, kto przyjął płatność: `partner` (Państwo, w aplikacji lub serwisie) albo `snap4id` (użytkownik
  zapłacił Snap4ID w Państwa serwisie). Przy `snap4id` pole `payment_ref` ma wartość `null`.
- Zdarzenie nie zawiera plików i nie mówi, którego użytkownika dotyczy: należy odszukać `job_id`, który
  [zapisano przy użytkowniku](/pl/backend/#skopiowanie-plików).

## Odbiór

`snap4id` to Państwa [klient Partner API](/pl/backend/#klient).

```ts
import express from 'express';

// The RAW body: never let a JSON body parser touch this route (a re-serialised body does not verify).
app.post('/webhooks/snap4id', express.raw({ type: '*/*' }), async (req, res) => {
  const result = await snap4id.verifyWebhook({ headers: req.headers, rawBody: req.body });
  if (!result.ok) {
    res.status(result.reason === 'keys_unavailable' ? 503 : 401).end(); // never 410 here
    return;
  }
  if (await alreadyProcessed(result.event.event_id)) {
    res.status(200).json({ duplicate: true });
    return;
  }
  await markPaid(result.event.job_id, result.event.payment);
  await rememberProcessed(result.event.event_id);
  res.status(200).end();
  // then, e.g., snap4id.getJob(jobId) and copy the files
});
```

Bez klienta: `createWebhookVerifier({ keysUrl: 'https://snap4.id/api/v1/partner/webhook-keys' })`.

## Zasady

| Wynik | Odpowiedź | Dlaczego |
| --- | --- | --- |
| zweryfikowane, nowe `event_id` | przetworzyć, potem `2xx` | dostarczone |
| zweryfikowane, `event_id` już przetworzone | `2xx`, nic nie robić | ponowienia mają tę samą treść i `event_id` |
| `keys_unavailable` | `503` | Snap4ID ponowi |
| każdy inny błąd | `401` (lub `400`), **nigdy `410`** | `410` na zawsze odrzuca prawdziwe zdarzenie |
| świadome zatrzymanie tego zdarzenia | `410` | jedyny sposób na zatrzymanie ponowień |

- Dostarczanie jest **co najmniej raz**, ponawiane z wydłużającym się odstępem przez **72 godziny** od `paid_at`;
  każda próba ma nowy znacznik czasu i podpis, ale tę samą treść. 5-minutowe okno podpisu nie chroni przed
  powtórzeniem; chroni deduplikacja po `event_id` (to UUID v5 identyfikatora zlecenia).
- Kolejność weryfikacji: obecność nagłówków, znany identyfikator klucza, `|teraz − x-timestamp| ≤ 5 min`, podpis
  Ed25519 nad `key_id\ntimestamp\nsha256(surowa treść)`, a następnie poprawne zdarzenie. Klucze są buforowane przez
  godzinę; nieznany identyfikator klucza powoduje jednorazowe ponowne pobranie (rotacja), najwyżej raz na minutę.
- Nigdy nie należy działać na treści, która nie przeszła weryfikacji. Nieudany webhook nigdy nie wpływa na zdjęcie:
  użytkownik i tak je dostaje.
- Aby zatrzymać dostarczanie przy zakończeniu współpracy, należy poprosić Snap4ID o wyłączenie webhooka.

Kontrakt: [Partner API](/pl/reference/partner-api/).

## Testy

- **Podpisane dane testowe.** `@snap4id-sdk/embed-protocol/node` ma funkcje do podpisywania webhooków i testowe klucze.
  Należy podpisać treść i sprawdzić, że odbiornik ją przyjmuje, zmienioną treść odrzuca z `401`, a na powtórzone
  `event_id` odpowiada `2xx` bez skutków ubocznych.
- **Z testowej strony.** Należy uruchomić [testową stronę Snap4ID](/pl/try-it/#uruchomienie-testowej-strony-snap4id) ze
  swoim adresem i ukończyć zdjęcie:

  ```sh
  FAKE_SNAP4ID_WEBHOOK_URL=http://127.0.0.1:3000/webhooks/snap4id npm run fake-page
  ```

  Odbiornik odczytuje wtedy klucze z testowej strony: jej adres należy podać jako `baseUrl` klienta. Z partnerów dla
  aplikacji webhooki wysyła tylko `test-backend`.
- **Własny kod zamiast naszego.** W katalogu `contracts/` repozytorium SDK są wektory testowe podpisu.

:::tip[Następny krok]
[Identyfikator partnera](/pl/go-live/onboarding/) albo uruchomienie: [aplikacja mobilna](/pl/go-live/checklist/),
[serwis internetowy](/pl/integrate/web/launch/).
:::
