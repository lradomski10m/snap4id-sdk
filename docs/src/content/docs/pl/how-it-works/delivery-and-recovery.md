---
title: Dostarczanie i odzyskiwanie
description: Jak pliki docierają do aplikacji co najmniej raz, co dzieje się po przerwaniu aplikacji i co musi być idempotentne.
documents: [app-embed, embed-protocol]
sourceHash: '3bf0117ca9e0'
sidebar:
  order: 4
---

Opłacone zdjęcie nie może zginąć, nawet jeśli aplikacja zostanie przerwana między płatnością a dostarczeniem.
Protokół zapewnia dostarczenie co najmniej raz; host przechowuje niewielki zapis każdego zlecenia i zakupu i przy
kolejnym uruchomieniu kończy przerwaną pracę. Komponent React Native robi to za Państwa; host natywny stosuje te same
zasady.

## Gwarancje

- **Dostarczenie co najmniej raz.** `job.completed` jest wysyłane raz na każde załadowanie strony opłaconego
  zlecenia i ponownie przy każdym jego otwarciu (`/embed/{partnerId}/job/{jobId}`). Należy je zapisywać
  idempotentnie według `jobId`. Komponent wywołuje `onCompleted`, dopóki nie zakończy się sukcesem, i jeszcze raz,
  jeśli aplikacja zostanie przerwana między „sukcesem” a jego własnym zapisem.
- **Zakupy są kończone dopiero po odblokowaniu** i tylko dla zlecenia, które odblokowały.
- **Odzyskiwanie przy każdym uruchomieniu.** Niezakończone zakupy w sklepie są przejmowane i odblokowywane;
  opłacone, a niedostarczone zlecenia są ponownie otwierane w ukrytym WebView, aby strona jeszcze raz wysłała
  `job.completed`. Użytkownik nic nie musi robić.

## Kopiować, nie linkować

Linki do plików są podpisane i ważne tak długo jak zlecenie: **30 dni**. Pliki, które mają zostać, należy
skopiować. Link, który wygasł, gdy zlecenie jeszcze istnieje, naprawia ponowne otwarcie zlecenia, które wysyła
świeże dane `job.completed`. Backend może też skopiować pliki przez `getJob` w Partner API.

## Scenariusze przerwania

| Przerwano, gdy… | Przy kolejnym uruchomieniu |
| --- | --- |
| był otwarty arkusz sklepu | zatwierdzony zakup zostaje znaleziony wśród niezakończonych zakupów sklepu i odblokowany; oczekujący pozostaje oczekujący (do 24 h) |
| po zapłacie, przed odblokowaniem | zakup jest nadal niezakończony: zostaje odblokowany ponownie (idempotentnie) |
| po odblokowaniu, przed dostarczeniem | zlecenie zostaje otwarte w tle i dostarczone |
| w trakcie zapisu plików | dostarczenie tego samego zlecenia przebiega ponownie |

## Duplikaty

Drugi zakup dla już opłaconego zlecenia jest zgłaszany jako `duplicate_purchase` **przed** jego zakończeniem, więc
przerwanie aplikacji może powtórzyć zgłoszenie, ale nigdy go nie zgubi. Każdą zgłoszoną transakcję należy zwrócić raz.

## Kilku użytkowników na jednym urządzeniu

Zlecenia i zakupy należy przechowywać osobno dla każdego zalogowanego użytkownika (w komponencie: osobny
`namespace` na użytkownika).

:::tip[Następny krok]
[Prywatność i zgody](/pl/how-it-works/privacy-and-consent/).
:::
