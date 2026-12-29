---
title: Państwa backend i Partner API
description: Kiedy potrzebny jest serwer, jak utworzyć i wymienić klucz oraz jak odczytać zdjęcie i skopiować jego pliki klientem Partner API.
documents: [partner-api]
sourceHash: '3fbef396a34c'
sidebar:
  label: Klient Partner API
---

Przez **Partner API** Państwa serwer rozmawia ze Snap4ID: odblokowuje zdjęcie, odczytuje je i pobiera jego pliki. Jest
takie samo dla aplikacji i serwisu internetowego.

Jest potrzebne, gdy:

- zakupy z **aplikacji** sprawdza Państwa własny backend: [własny backend](/pl/set-up-payments/your-backend/);
- **serwis internetowy** sam odblokowuje zdjęcia: [endpoint odblokowujący](/pl/integrate/web/your-backend/);
- **pliki mają trafić na serwer**, niezależnie od tego, skąd pochodzą.

## Państwa klucze

Serwer podpisuje wywołania parą kluczy Ed25519. Należy ją utworzyć i przesłać do Snap4ID **tylko część publiczną**
(`partner.pub.pem`). W odpowiedzi otrzymują Państwo **identyfikator klucza** (key id).

```sh
openssl genpkey -algorithm ed25519 -out partner.pem
openssl pkey -in partner.pem -pubout -out partner.pub.pem
```

Klucz prywatny należy przechowywać w menedżerze sekretów serwera. Nigdy nie wolno umieszczać go w aplikacji,
na stronie internetowej ani w repozytorium.

Wymiana klucza: zarejestrować nowy, przełączyć na niego serwer, a potem poprosić Snap4ID o unieważnienie starego.

## Klient

Dla Node:

```sh
npm install @snap4id-sdk/partner-api
```

```ts
import { createPartnerClient } from '@snap4id-sdk/partner-api';

export const snap4id = createPartnerClient({
  baseUrl: 'https://snap4.id',
  partnerId: 'your-partner-id',
  keyId: process.env.SNAP4ID_KEY_ID!,
  privateKey: process.env.SNAP4ID_PRIVATE_KEY!, // PKCS#8 PEM
});
```

Inny język? Wywołania i podpis opisuje [dokumentacja Partner API](/pl/reference/partner-api/), a w katalogu `contracts/`
repozytorium SDK są wektory testowe dla kodu podpisującego.

## Odczyt zdjęcia

`getJob` zwraca Państwa zlecenie: czy jest opłacone (`paid`), jego kod zamówienia, a po opłaceniu także pliki.

```ts
import type { PartnerClient } from '@snap4id-sdk/partner-api';

declare const snap4id: PartnerClient;
declare function copyToStorage(url: string, filename: string): Promise<void>;

export async function copyPhoto(jobId: string) {
  const job = await snap4id.getJob(jobId);
  if (job.paid) for (const file of job.artifacts ?? []) await copyToStorage(file.url, file.filename);
}
```

Każdy plik to `{ code, title, mime_type, filename, url, expires_at }`.

## Skopiowanie plików

Linki przestają działać po **30 dniach**, gdy Snap4ID usuwa zdjęcie. Dlatego pliki należy skopiować, powyższym kodem:

- zaraz po własnym udanym odblokowaniu albo
- po [webhooku `job.paid`](/pl/set-up-payments/webhooks/).

Nazwy plików zawierają kod zamówienia, na przykład `snap4id-7K3M9Q-<code>.jpg`, więc nie kolidują w jednym zasobniku.

Ani webhook, ani `getJob` nie mówią, dla którego z Państwa użytkowników jest zdjęcie. Identyfikator zlecenia należy
zapisać przy użytkowniku. Aplikacja wysyła go na serwer razem z zakupem albo z `onCompleted`. W serwisie internetowym
należy go zapisać, [gdy zdjęcie się zaczyna](/pl/integrate/web/your-backend/#zapisanie-czyje-to-zdjęcie).

## Błędy

Nieudane wywołanie rzuca błąd z polem `code`, na przykład `not_found` dla zlecenia, które nie należy do Państwa. Klient
sam powtarza to, co można bezpiecznie powtórzyć. Wszystkie kody: [kody błędów](/pl/reference/errors/#partner-api). Pisząc
do wsparcia, należy podać `requestId` błędu.

:::tip[Następny krok]
[Webhooki](/pl/set-up-payments/webhooks/): powiadomienie, gdy zdjęcie zostanie opłacone.
:::
