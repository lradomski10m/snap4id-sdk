---
title: Państwa endpoint odblokowujący
description: Gdy to Państwo odblokowują zdjęcia w swoim serwisie - sprawdzenie użytkownika, ochrona kredytów na zdjęcia i odblokowanie podpisanym wywołaniem.
documents: [web-embed, partner-api]
sourceHash: 'ffdfca3442f6'
sidebar:
  label: Endpoint odblokowujący
---

Dla serwisów, w których zdjęcie [**odblokowują Państwo**](/pl/integrate/web/payments/#odblokowują-państwo). Skrypt pyta
ten endpoint, a Państwa serwer odblokowuje zdjęcie podpisanym wywołaniem Snap4ID.

Gdy użytkownik płaci Snap4ID, potrzebna jest tylko jedna część tej strony:
[zapisanie, czyje to zdjęcie](#zapisanie-czyje-to-zdjęcie).

Potrzebna jest para kluczy i klient Partner API: [Państwa backend](/pl/backend/#państwa-klucze).

## Co wysyła skrypt

```http
POST /api/photo/unlock
Content-Type: application/json
X-Snap4ID-Embed: 1

{"jobId": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42", "paymentRef": "3b241101-e2bb-4255-8caf-4136c566a962"}
```

Wysyła też Państwa ciasteczka i nagłówki zwrócone przez `unlockHeaders`. Nie podąża za przekierowaniami.

## Sześć kroków

1. **Kto to jest?** Sprawdzić sesję użytkownika.
2. **Czy żądanie pochodzi z Państwa strony?** Wymagać nagłówka `X-Snap4ID-Embed` oraz `Origin` równego adresowi
   własnego serwisu ([dlaczego](/pl/integrate/web/security/#ochrona-endpointu-przed-innymi-serwisami)).
3. **Czy to jego zdjęcie?** `jobId` musi być wcześniej
   [zapisany dla tego użytkownika](#zapisanie-czyje-to-zdjęcie). Jeśli nie jest, odpowiedzieć `404` i zakończyć. Inaczej
   kredyt jednego użytkownika mógłby opłacić zdjęcie kogoś innego.
4. **Czy należy mu się zdjęcie?** Znaleźć niewykorzystany **kredyt na zdjęcie**: jedno opłacone lub zaakceptowane
   zdjęcie w Państwa bazie. Jeden kredyt odblokowuje jedno zdjęcie.
   Identyfikator kredytu trafia do Snap4ID jako `transaction_id`: litery, cyfry i `. _ : -`, do 128 znaków, bez danych
   osobowych. Na cokolwiek innego Snap4ID odpowiada `400 invalid_request` (`@snap4id-sdk/partner-api` odrzuca to
   wcześniej, przed wysłaniem, z `invalid_argument`).
5. **Zarezerwować** kredyt dla tego `jobId`, w jednej transakcji bazy danych, **przed** wywołaniem Snap4ID. Pozostaje
   zarezerwowany, dopóki nie przyjdzie jednoznaczna odpowiedź.
6. **Odblokować**, a potem odpowiedzieć przeglądarce.

W krokach 5 i 6 łatwo o błąd: dwie karty, awaria albo zgubiona odpowiedź mogą zużyć kredyt dwa razy lub go stracić.
Dlatego nie warto pisać ich samemu. Wystarczy skopiować
[`web-unlock.ts`](https://github.com/lradomski10m/snap4id-sdk/blob/main/packages/typescript/partner-api/examples/web-unlock.ts),
jeden plik bez frameworka. Kredyt nazywa się w nim `grant`, a komentarze wyjaśniają każdy przypadek.

```ts
import { createPartnerClient } from '@snap4id-sdk/partner-api';
import { checkBrowserRequest, unlockWithGrant, type GrantStore } from './web-unlock';

const snap4id = createPartnerClient({
  baseUrl: 'https://snap4.id',
  partnerId: 'your-partner-id',
  keyId: process.env.SNAP4ID_KEY_ID!,
  privateKey: process.env.SNAP4ID_PRIVATE_KEY!, // PKCS#8 PEM
});

declare const grants: GrantStore; // your database: one `transaction` method
declare function jobOwner(jobId: string): Promise<string | undefined>; // your database: who the job was saved for

export async function handleUnlock(
  headers: Record<string, string | string[] | undefined>,
  userId: string | undefined, // from your session
  { jobId, paymentRef }: { jobId: string; paymentRef: string },
) {
  if (!userId) return { status: 401, body: {} };
  if (!checkBrowserRequest(headers, { portalOrigin: 'https://portal.example.com' })) return { status: 403, body: {} };
  if ((await jobOwner(jobId)) !== userId) return { status: 404, body: {} };
  return unlockWithGrant(
    { client: snap4id, grants, environment: 'production', log: console.warn },
    { userId, jobId, paymentRef },
  );
}
```

Zwrócone `status` i `body` (jako JSON) należy odesłać przeglądarce. Dla testów, które nie mają być rozliczane, należy
użyć `environment: 'sandbox'`; na `https://snap4.id` Snap4ID musi to najpierw włączyć dla Państwa.

## Zapisanie, czyje to zdjęcie

Gdy Snap4ID utworzy zlecenie, należy wysłać jego identyfikator na swój serwer, z tą samą sesją:

```js
function saveJob({ jobId }) {
  return fetch('/api/photo/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Snap4ID-Embed': '1' },
    body: JSON.stringify({ jobId }),
  });
}

// HTML setup: the script fires an event on the element. With `open`, `mount` or React: `onJobCreated: saveJob`.
document.addEventListener('snap4id:job-created', (event) => saveJob(event.detail));
```

Ten endpoint sprawdza sesję, nagłówek i `Origin` tak jak endpoint odblokowujący. Identyfikator pochodzi z przeglądarki,
więc przyjąć go można tylko wtedy, gdy `getJob` zwraca to zlecenie i nie ma go inny użytkownik:

```ts
import { isPartnerApiError, type PartnerClient } from '@snap4id-sdk/partner-api';
import { checkBrowserRequest } from './web-unlock';

declare const snap4id: PartnerClient;
/** Your database: saves the job for this user if nobody has it, and says whether it is theirs now. */
declare function claimJob(jobId: string, userId: string): Promise<boolean>;

export async function handleSaveJob(
  headers: Record<string, string | string[] | undefined>,
  userId: string | undefined, // from your session
  { jobId }: { jobId: string },
) {
  if (!userId) return { status: 401 };
  if (!checkBrowserRequest(headers, { portalOrigin: 'https://portal.example.com' })) return { status: 403 };
  try {
    await snap4id.getJob(jobId);
  } catch (error) {
    return { status: isPartnerApiError(error) && error.code === 'not_found' ? 404 : 503 };
  }
  return { status: (await claimJob(jobId, userId)) ? 200 : 404 };
}
```

Zapis może się nie udać albo być jeszcze w drodze, gdy przyjdzie żądanie odblokowania. **Odblokowanie i tak odpowiada
wtedy `404`**: tego sprawdzenia nigdy nie wolno pomijać. Żaden kredyt nie jest zużywany, użytkownik widzi prośbę o
ponowną próbę, a kolejna próba się powiedzie, gdy identyfikator będzie już zapisany. Dlatego zapis, który nie dostał
odpowiedzi albo dostał `5xx`, należy powtórzyć, a także wysłać go ponownie z `onCompleted`.

## Odpowiedzi

Muszą się zgadzać i status, i treść.

| Endpoint odpowiada | Użytkownik widzi | Skrypt |
| --- | --- | --- |
| `200` `{"status":"unlocked"}` | zdjęcia, gdy zlecenie jest opłacone | koniec |
| `202` `{"status":"pending"}` | oczekiwanie na akceptację; można wyjść | koniec |
| `403` `{"status":"denied"}` | brak zdjęcia w pakiecie | nie ponawia |
| `429`, `5xx`, brak odpowiedzi w 20 s | prośbę o ponowną próbę | ponawia dwa razy, po 1 s i 3 s |
| cokolwiek innego, także `401` i `404` | prośbę o ponowną próbę | nie ponawia |

Skrypt czeka 20 s, więc na całe żądanie należy dać mniej: przykład używa 12 s.

## Bezpieczne powtórzenia

Skrypt ponawia, użytkownik naciska przycisk jeszcze raz albo zamyka okno i otwiera je, gdy pierwsze żądanie wciąż
trwa. Dwa wywołania dla jednego zlecenia mogą się więc nakładać. Powtórne odblokowanie tym samym kredytem i dla tego
samego zlecenia jest w Snap4ID bezpieczne; Państwa endpoint też musi być. Przykład jest.

## Odpowiedzi Snap4ID, na które warto uważać

| Kod | Znaczenie | Co zrobić |
| --- | --- | --- |
| `transaction_already_used` | ten kredyt odblokował inne zlecenie | może się zdarzyć przez chwilę tuż po zwolnieniu kredytu: odczekać 1 s i spróbować jeszcze raz (przykład tak robi) |
| `already_paid` | zlecenie opłacono już w inny sposób | kredyt jest znowu **wolny**, nie ma czego zwracać; odpowiedzieć `unlocked` |

Wszystkie kody: [kody błędów](/pl/reference/errors/#partner-api).

## Akceptacja później

Jeśli ktoś musi najpierw zaakceptować zdjęcie, należy wykonać kroki od 1 do 3, a potem zapisać `jobId` i `paymentRef`
przy użytkowniku i odpowiedzieć `202 {"status":"pending"}`. Po akceptacji trzeba samodzielnie wywołać `unlockWithGrant`
z zapisanymi wartościami. Okno, które jest jeszcze otwarte, pokaże zdjęcia.

## Pobranie zdjęcia

Użytkownik może pobrać je na stronie. Aby mieć je także na swoim serwerze, należy
[skopiować pliki](/pl/backend/#skopiowanie-plików) zaraz po udanym odblokowaniu.

:::tip[Następny krok]
[Ustawienia bezpieczeństwa](/pl/integrate/web/security/).
:::
