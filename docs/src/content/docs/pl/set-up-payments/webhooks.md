---
title: Odbiór webhooka job.paid
description: Odbiór podpisanego zdarzenia job.paid w backendzie, weryfikacja na surowej treści i deduplikacja.
documents: [partner-api]
sourceHash: '34a72d86e438'
sidebar:
  label: Webhooki
  order: 4
---

Gdy Państwa zlecenie zostanie opłacone, Snap4ID może wysłać `POST` z podpisanym zdarzeniem `job.paid` na adres
webhooka (ustalany przy wdrożeniu). Jest to opcjonalne i przydatne niezależnie od tego, kto sprawdza zakupy: do rejestrowania płatności
po stronie serwera i kopiowania plików z backendu.

```json
{
  "event_id": "3b494732-257b-5290-bd93-33a64be78a6f",
  "type": "job.paid",
  "job_id": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42",
  "payment_ref": "3b241101-e2bb-4255-8caf-4136c566a962",
  "order_code": "7K3M9Q",
  "paid_at": "2026-11-24T12:00:00.000Z"
}
```

## Odbiór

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
  await markPaid(result.event.job_id, result.event.payment_ref);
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
- Nigdy nie należy działać na treści, która nie przeszła weryfikacji. Nieudany webhook nigdy nie wpływa na zlecenie
  ani na dostarczenie do aplikacji.
- Aby zatrzymać dostarczanie przy zakończeniu współpracy, należy poprosić Snap4ID o wyłączenie webhooka.

Kontrakt: [Partner API](/pl/reference/partner-api/).

:::tip[Następny krok]
[Testy backendu](/pl/test/your-backend/) z podpisanymi danymi testowymi.
:::
