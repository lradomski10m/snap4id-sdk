---
title: Partner API
description: Dokumentacja Partner API jest dostępna po angielsku; ta strona krótko opisuje, co w niej jest.
documents: [partner-api]
---

Szczegółowa dokumentacja Partner API (endpointy, parametry, przykłady żądań i odpowiedzi, podpisywanie, webhook
`job.paid`) jest generowana z dokumentu OpenAPI i dostępna **wyłącznie po angielsku**:
[Partner API (English)](/reference/partner-api/).

W skrócie:

- **Odblokowanie zlecenia** po zweryfikowaniu zakupu przez Państwa backend: `POST /api/v1/partner/jobs/{jobId}/unlock`.
- **Odczyt zlecenia** i jego plików: `GET /api/v1/partner/jobs/{jobId}`.
- **Klucze webhooka** do weryfikacji `job.paid`: `GET /api/v1/partner/webhook-keys` (bez podpisu).
- Każde inne żądanie jest podpisane kluczem Ed25519 Państwa backendu; `@snap4id-sdk/partner-api` podpisuje, ponawia i
  parsuje za Państwa. Kody błędów po polsku: [kody błędów](/pl/reference/errors/#partner-api).
