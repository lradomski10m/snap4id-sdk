---
title: Bezpieczeństwo w serwisie internetowym
description: Dozwolone adresy, wpisy Content Security Policy i Permissions-Policy, ochrona endpointu odblokowującego i przypięcie wersji skryptu.
documents: [web-embed]
sourceHash: '893db40439c8'
sidebar:
  label: Bezpieczeństwo
---

## Dozwolone adresy

Stronę Snap4ID mogą wyświetlać tylko serwisy z Państwa listy. Identyfikator partnera jest widoczny w źródle strony, ale
inny serwis, który go użyje, niczego nie dostanie: przeglądarka nie pozwoli umieścić strony w ramce, a strona sprawdza
okno nadrzędne, zanim cokolwiek pokaże.

- **Adresy dodaje Snap4ID.** Prosimy zgłaszać je z wyprzedzeniem.
- Należy podawać dokładne adresy, np. `https://portal.example.com`. Bez symboli wieloznacznych: `www.example.com` i
  `example.com` to dwa różne serwisy.
- Usunięty adres przestaje działać w ciągu około 6 minut. Okno, które jest już otwarte, działa do zamknięcia.
- Jeśli inny serwis osadza Państwa stronę w ramce, też musi być na liście.

## Przeglądarka nigdy nie decyduje

Zdjęcie jest darmowe dopiero po podpisanym odblokowaniu z Państwa serwera albo po płatności na rzecz Snap4ID.
`onCompleted`, zdarzenia i cokolwiek innego w przeglądarce służą tylko do wyświetlania. Nie należy na ich podstawie
zapisywać płatności ani niczego wydawać.

## Nagłówki bezpieczeństwa

Nie ma jeszcze `Content-Security-Policy`? Warto rozważyć wysyłanie `frame-src https://snap4.id` jako dodatkowej
ochrony: przeglądarka odrzuci wtedy każdą inną ramkę na Państwa stronach, więc trzeba wymienić także pozostałe.

Jeśli serwis już wysyła te nagłówki, poniższe wpisy należy **dodać** do istniejących. W `Content-Security-Policy`:

```text
script-src https://snap4.id
frame-src https://snap4.id
```

W `Permissions-Policy`:

```text
camera=(self "https://snap4.id"), payment=(self "https://snap4.id" "https://js.stripe.com")
```

- `payment` jest potrzebne tylko wtedy, gdy użytkownik płaci Snap4ID.
- Jeśli adres odblokowania jest na innym originie, należy dodać go do `connect-src`.
- Skrypt nie wymaga `'unsafe-inline'`.
- Przy pakiecie npm skrypt jest częścią Państwa kodu, więc `script-src https://snap4.id` nie jest potrzebne.
- Izolacja cross-origin (COOP / COEP) nie jest obsługiwana.

Aby inne serwisy nie mogły osadzać Państwa stron w ramkach, warto też wysyłać
`Content-Security-Policy: frame-ancestors 'self'`.

## Ochrona endpointu przed innymi serwisami

Obcy serwis może sprawić, że przeglądarka Państwa zalogowanego użytkownika wywoła endpoint odblokowujący i zużyje jego
kredyt. Dlatego:

- odblokowywać wolno tylko `jobId` [zapisany dla tego użytkownika](/pl/integrate/web/your-backend/#zapisanie-czyje-to-zdjęcie),
  inaczej kredyt jednego użytkownika mógłby opłacić zdjęcie kogoś innego;
- należy wymagać nagłówka `X-Snap4ID-Embed` **oraz** `Origin` równego adresowi własnego serwisu;
- jeśli framework ma token CSRF, warto go też użyć i przekazać przez `unlockHeaders`;
- nie należy polegać wyłącznie na ciasteczkach `SameSite`.

Jeśli endpoint jest na innym originie niż strona, wymaga `https` i CORS: trzeba zezwolić na origin strony z
credentials oraz na nagłówki `Content-Type`, `X-Snap4ID-Embed` i własne.

## Przypięcie wersji skryptu

`https://snap4.id/web-embed/v1.js` otrzymuje poprawki bez żadnych zmian po Państwa stronie, dlatego nie ma hasha
integralności. Aby samemu decydować, kiedy zmienia się kod, należy zainstalować `@snap4id-sdk/web-embed` z npm i
przypiąć wersję.

Skrypt nie zapisuje niczego w przeglądarce.

:::tip[Następny krok]
[Testy i uruchomienie](/pl/integrate/web/launch/).
:::
