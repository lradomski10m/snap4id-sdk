---
title: Testy sprawdzania zakupów
description: Gdy zakupy z aplikacji sprawdzają Państwo - testowe potwierdzenia oraz tryb backend testowej strony Snap4ID.
documents: [partner-api, purchase-verifier]
sourceHash: '2f3ad1fd0b10'
sidebar:
  label: Państwa sprawdzanie zakupów
---

Gdy zakupy sprawdzają Państwo: we [własnym backendzie](/pl/set-up-payments/your-backend/) (lub na [naszym serwerze weryfikatora](/pl/set-up-payments/our-verifier-server/)).

- **Potwierdzenia.** `verifyReceipt` z `policy: { deployment: 'test', acceptTestReceipts: true }` akceptuje
  potwierdzenia testowego sklepu, więc endpoint można przetestować od początku do końca bez sklepu. Kod produkcyjny
  zachowuje `deployment: 'production', acceptTestReceipts: false`.
- **Od początku do końca.** [Testowa strona Snap4ID](/pl/test/fake-store/#testowa-strona-snap4id) z SDK
  z partnerem `test-backend`: Państwa aplikacja wysyła potwierdzenia do Państwa backendu, backend odblokowuje przez
  Partner API strony (adres bazowy `http://127.0.0.1:8090`, podpis testowym kluczem partnera, który strona zapisuje w
  `.local/test-keys/partner.ed25519.private.pem` w kopii repozytorium SDK, identyfikator klucza w
  `.local/test-keys/key-ids.json`), a strona wysyła podpisane webhooki `job.paid` na `FAKE_SNAP4ID_WEBHOOK_URL`.
  [`examples/partner-backend`](https://github.com/lradomski10m/snap4id-sdk/tree/main/examples/partner-backend) z SDK działa w ten sposób od razu (zob. jego README).

Przypadki warte testu: udane odblokowanie, powtórzone odblokowanie (idempotentne, ta sama odpowiedź), `already_paid`
zapisane jako zwrot, błąd ponawialny pozostawiający zakup jako oczekujący oraz jego późniejsze odblokowanie przez
odzyskiwanie.

Odbiornik webhooka ma [własne testy](/pl/set-up-payments/webhooks/#testy).

:::tip[Następny krok]
[Lista kontrolna uruchomienia](/pl/go-live/checklist/).
:::
