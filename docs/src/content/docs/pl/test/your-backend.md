---
title: Testy backendu
description: Podpisane dane testowe dla odbiorców webhooków i wywołań Partner API, testowe potwierdzenia oraz tryb backend testowej strony Snap4ID.
documents: [partner-api, purchase-verifier, embed-protocol]
sourceHash: 'c9b78e00ba81'
sidebar:
  label: Państwa backend
  order: 4
---

Gdy zakupy sprawdzają Państwo: we [własnym backendzie](/pl/set-up-payments/your-backend/) (lub na [naszym serwerze weryfikatora](/pl/set-up-payments/our-verifier-server/)).

- **Odbiorca webhooka.** `@snap4id-sdk/embed-protocol/node` zawiera funkcje podpisywania webhooków i klucze testowe;
  należy podpisać przykładową treść i sprawdzić, że odbiorca ją akceptuje, odrzuca zmienioną treść kodem `401`, a na
  powtórzone `event_id` odpowiada `2xx` bez skutków ubocznych.
- **Wektory podpisów.** Katalog `contracts/` w repozytorium SDK zawiera wektory testowe podpisów dla żądań Partner API
  i webhooków: można je uruchomić na własnym kodzie podpisującym.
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

:::tip[Następny krok]
[Uruchomienie](/pl/go-live/checklist/).
:::
