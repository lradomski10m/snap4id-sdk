---
title: Skrypt dla serwisów internetowych
description: Opis skryptu i komponentu React - atrybuty, opcje, zdarzenia, błędy, kontynuowanie zdjęcia, przeglądarki i ograniczenia.
documents: [web-embed]
sourceHash: '8a291ad719e5'
sidebar:
  label: Skrypt dla serwisów
---

Skrypt, pakiet npm `@snap4id-sdk/web-embed` i jego komponent React. Na początek:
[szybki start](/pl/integrate/web/).

## Atrybuty HTML

| Atrybut | Znaczenie |
| --- | --- |
| `data-snap4id` | identyfikator partnera (wymagany) |
| `data-unlock-url` | Państwa endpoint odblokowujący; potrzebny, gdy odblokowują Państwo |
| `data-display` | `modal` (domyślnie): okno nad stroną. `inline`: wewnątrz elementu ([sposoby pokazania](/pl/integrate/web/ways-to-show/)) |
| `data-label` | tekst przycisku |
| `data-job-id` | otwiera to zlecenie zamiast nowego |

Na `<button data-snap4id="…">` skrypt używa Państwa przycisku. W każdym innym elemencie dodaje własny (tryb inline
pokazuje Snap4ID od razu). Elementy dodane później też są obsługiwane, poza tymi we własnych shadow roots: tam należy
użyć `Snap4ID.mount`. Błędy w atrybutach są zgłaszane w konsoli przeglądarki.

## JavaScript

`Snap4ID.open(options)` otwiera okno; `Snap4ID.mount(element, options)` pokazuje Snap4ID wewnątrz elementu. W pakiecie
npm to `open` i `mount`. Obie funkcje zwracają uchwyt (handle). Błędna opcja rzuca wyjątek.

| Opcja | Znaczenie |
| --- | --- |
| `partnerId` | identyfikator partnera (wymagany) |
| `unlockUrl` | endpoint odblokowujący: ten sam origin albo `https` |
| `unlockHeaders` | zwraca dodatkowe nagłówki, np. token CSRF; wywoływana przy każdej próbie |
| `unlock` | własna funkcja zamiast `unlockUrl` (nie obie naraz) |
| `jobId` | otwiera to zlecenie; puste oznacza brak |
| `consent` | `{ statistics: true }` włącza analitykę; bez tego jest wyłączona |
| `theme` | [tokeny motywu](/pl/customize/theme/#tokeny), odczytywane przy otwarciu okna |
| `copy` | [Państwa teksty](/pl/customize/texts/#identyfikatory-tekstów) na stronie Snap4ID |
| `onJobCreated`, `onCompleted`, `onClose`, `onError` | [zdarzenia](#zdarzenia) |
| `origin` | tylko npm, do testów; domyślnie `https://snap4.id` |

```ts
import { open, type UnlockReply, type UnlockRequest } from '@snap4id-sdk/web-embed';

declare function askMyServer(jobId: string, paymentRef: string): Promise<boolean>;

// Defined once, outside the click handler: an unfinished photo is remembered per function.
const unlock = async ({ jobId, paymentRef }: UnlockRequest): Promise<UnlockReply> =>
  (await askMyServer(jobId, paymentRef)) ? { status: 'unlocked' } : { status: 'denied' };

const handle = open({
  partnerId: 'your-partner-id',
  unlock,
  theme: { 'color.accent.primary': '#a855f7' },
  copy: { 'payment.order': { pl: 'Pobierz zdjęcie', 'en-us': 'Get the photo' } },
});

handle.setConsent({ statistics: true }); // the user changed their choice
```

Funkcja `unlock` dostaje `{ jobId, paymentRef }` i zwraca `{ status: 'unlocked' | 'pending' | 'denied' }`. Ma na to
20 s i jest ponawiana, gdy rzuci wyjątek, dlatego **musi być bezpieczna przy powtórzeniu**. Do `open` należy **za każdym
razem przekazywać tę samą funkcję** albo podać `jobId`: nowe `async () => …` przy każdym kliknięciu zaczyna nowe zdjęcie
zamiast kontynuować poprzednie.

| Uchwyt | Działanie |
| --- | --- |
| `close()` | zamyka, wywołuje `onClose`, pamięta niedokończone zlecenie |
| `destroy()` | usuwa wszystko bez zdarzeń i zapomina zlecenie |
| `setConsent({ statistics })` | przekazuje stronie nową zgodę |

Otwarte jest jedno okno naraz: drugie `open` zamyka pierwsze.

## Zdarzenia

| Callback | Zdarzenie DOM | Dane |
| --- | --- | --- |
| `onJobCreated` | `snap4id:job-created` | `{ jobId }` |
| `onCompleted` | `snap4id:completed` | `{ jobId, orderCode, artifacts }` |
| `onClose` | `snap4id:close` | `{ jobId? }` |
| `onError` | `snap4id:error` | `{ code, message, fatal, jobId? }` |

Zdarzenia DOM bąbelkują od elementu z `data-snap4id` albo tego, który przekazano do `mount`; dane są w
`event.detail`.

```js
document.addEventListener('snap4id:completed', (event) => console.log(event.detail.orderCode));
```

`onCompleted` **nie jest dowodem płatności**: należy
[sprawdzić to na serwerze](/pl/integrate/web/payments/#skąd-wiadomo-że-zdjęcie-jest-opłacone). Każdy plik to `{ code, title, mimeType, filename, url, expiresAt }`.

## Błędy

| Kod | Znaczenie | Co zrobić |
| --- | --- | --- |
| `origin_not_allowed` | serwisu nie ma na Państwa liście, a strona załadowała się na tyle, by to powiedzieć | poprosić Snap4ID o [dodanie adresu](/pl/integrate/web/security/#dozwolone-adresy) |
| `embed_unavailable` | nieznany identyfikator partnera albo serwisy internetowe nie są dla niego włączone | sprawdzić identyfikator; zapytać Snap4ID |
| `verification_failed` | nie udało się zweryfikować przeglądarki. Strona przeładowuje się raz, a potem pokazuje komunikat o nieudanej weryfikacji z przyciskiem ponowienia | nic: po Państwa stronie nie ma czego naprawiać |
| `load_timeout` | nic się nie załadowało w 20 s: serwisu nie ma na liście (przeglądarka blokuje stronę), blokują to Państwa nagłówki bezpieczeństwa albo przeglądarka jest za stara | sprawdzić [dozwolone adresy](/pl/integrate/web/security/#dozwolone-adresy) i [nagłówki bezpieczeństwa](/pl/integrate/web/security/#nagłówki-bezpieczeństwa); użytkownik może spróbować ponownie |
| `unlock_not_configured` | odblokowują Państwo, ale nie podano adresu ani funkcji odblokowania | dodać `data-unlock-url` lub `unlockUrl` |

Wszystkie te błędy są krytyczne. Własne kody strony, np. `processing_failed` czy `job_not_found`, przychodzą tak samo:
zob. [kody błędów](/pl/reference/errors/#wiadomość-mostka-error).

## React

`<Snap4ID>` z `@snap4id-sdk/web-embed/react` przyjmuje wszystkie opcje oraz `display`, `label`, `className` i
`style`. Przy `display="inline"` renderuje `<div>`, w przeciwnym razie przycisk.

```tsx
import { Snap4ID } from '@snap4id-sdk/web-embed/react';

export function Photo({ statistics }: { statistics: boolean }) {
  return (
    <Snap4ID
      partnerId="your-partner-id"
      unlockUrl="/api/photo/unlock"
      display="inline"
      consent={{ statistics }}
      onCompleted={({ orderCode }) => console.log(orderCode)}
    />
  );
}
```

Używane są zawsze najnowsze callbacki. Nowe `consent` trafia do otwartej strony. Odmontowanie usuwa wszystko.

Każdy komponent pamięta własne niedokończone zdjęcie. Gdy ten sam komponent ma pokazać inną osobę, należy nadać mu `key`
tej osoby. Nowe `jobId` otwiera to zlecenie; wyczyszczenie `jobId` zostawia zdjęcie na ekranie.

## Kontynuowanie zdjęcia

- **Zamknięcie i ponowne otwarcie** na tej samej stronie: użytkownik wraca tam, gdzie skończył.
- **Po przeładowaniu strony** albo po ukończeniu zdjęcia: nowe zdjęcie. Aby kontynuować po przeładowaniu lub na innym
  urządzeniu, należy zapisać identyfikator z `onJobCreated` przy użytkowniku i przekazać go jako `jobId` lub
  `data-job-id`.
- **Z własną funkcją `unlock`** w `open`: tylko po przekazaniu tej samej funkcji albo `jobId`.
- **`jobId`, które już nie działa** (`job_not_found`, `processing_failed`), jest pomijane do przeładowania strony, więc
  użytkownik kontynuuje nowe zdjęcie.
- **Kilka osób na jednej stronie** (np. dwoje dzieci jednego rodzica): między nimi wywołać `destroy()` albo przekazać
  `jobId` każdej z nich. Przy samych atrybutach HTML należy podmienić element lub przeładować stronę.

## Przeglądarki i ograniczenia

- Chrome i Edge 111, Firefox 115, Safari i iOS 16.4 lub nowsze. Apple Pay wymaga Safari 17.
- Przycisk **wstecz** w telefonie opuszcza Państwa stronę; nie zamyka okna.
- Strony otwarte jako `file://` nie działają.
- Chromium wypisuje „Unrecognized feature: 'web-share'”. To niegroźne.

:::tip[Następny krok]
[Testy i uruchomienie](/pl/integrate/web/launch/).
:::
