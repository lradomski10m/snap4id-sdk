---
title: Płatności w serwisie internetowym
description: Odblokowują Państwo zdjęcie ze swojego serwera albo użytkownik płaci Snap4ID na stronie - co się dzieje, co trzeba zbudować i skąd wiadomo, że zdjęcie jest opłacone.
documents: [web-embed, partner-api]
sourceHash: 'c75cae42858c'
sidebar:
  label: Płatności
---

Albo **odblokowują Państwo** zdjęcie, albo **użytkownik płaci Snap4ID**. Należy powiedzieć Snap4ID, który wariant ma
działać: ustawia się go dla konta, a nie na stronie. Wybór następuje przy
[nadaniu identyfikatora partnera](/pl/go-live/onboarding/).

## Odblokowują Państwo

To Państwo decydują, kto dostaje zdjęcie: kursant, którego kurs je obejmuje, klient, który Państwu zapłacił, albo członek
klubu. Strona nie pokazuje ceny, tylko przycisk **Odbierz zdjęcie**.

1. Użytkownik naciska przycisk.
2. Skrypt pyta **Państwa endpoint**, ze zwykłą sesją użytkownika: czy ten użytkownik może dostać to zdjęcie?
3. Serwer sprawdza swoją regułę i wysyła do Snap4ID podpisane odblokowanie.
4. Endpoint odpowiada, a strona pokazuje wynik:

| Endpoint odpowiada | Użytkownik widzi |
| --- | --- |
| `200` `{"status":"unlocked"}` | zdjęcia |
| `202` `{"status":"pending"}` | oczekiwanie na akceptację |
| `403` `{"status":"denied"}` | brak zdjęcia w pakiecie |

Ewentualną płatność przyjmują Państwo po swojemu, a użytkownik akceptuje Państwa regulamin.

Budowa: [Państwa endpoint odblokowujący](/pl/integrate/web/your-backend/), z gotowym kodem.

## Użytkownik płaci Snap4ID

Użytkownik płaci na stronie: kartą, przez Apple Pay, Google Pay lub BLIK. Niczego nie trzeba do tego budować:
należy pominąć `data-unlock-url`.

- Sprzedawcą jest Snap4ID: pokazuje swój regulamin, przyjmuje płatność i wysyła e-mail o zamówieniu.
- Użytkownik płaci cenę z cennika Snap4ID. Nie ma kodów rabatowych ani przelewów bankowych takich jak Przelewy24.
- Państwa udział określa umowa partnerska.
- Apple Pay wymaga Safari 17. Snap4ID rejestruje do niego Państwa serwis.

Jeśli serwis wysyła nagłówek `Permissions-Policy`, trzeba w nim
[zezwolić na `payment`](/pl/integrate/web/security/#nagłówki-bezpieczeństwa).

## Skąd wiadomo, że zdjęcie jest opłacone

Nigdy z przeglądarki. Na serwerze:

- **Odblokowują Państwo:** mówi o tym własne udane odblokowanie.
- **Użytkownik płaci Snap4ID:** informuje o tym [webhook `job.paid`](/pl/set-up-payments/webhooks/) albo można zapytać
  przez [`getJob`](/pl/backend/#odczyt-zdjęcia).

Aby wiedzieć, **czyje** to zdjęcie, należy
[zapisać identyfikator zlecenia przy użytkowniku](/pl/integrate/web/your-backend/#zapisanie-czyje-to-zdjęcie), gdy zdjęcie
się zaczyna. Jest to potrzebne w obu wariantach.

:::tip[Następny krok]
Odblokowują Państwo: [endpoint odblokowujący](/pl/integrate/web/your-backend/). Użytkownik płaci Snap4ID:
[bezpieczeństwo](/pl/integrate/web/security/).
:::
