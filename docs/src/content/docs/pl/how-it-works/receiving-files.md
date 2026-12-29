---
title: Odbiór plików
description: Jakie pliki ma opłacone zdjęcie, jak długo są dostępne i jak trafiają do użytkownika, do aplikacji lub serwisu oraz na Państwa serwer.
documents: [app-embed, embed-protocol, partner-api, web-embed]
sourceHash: '807313381438'
---

Gdy zdjęcie jest opłacone, wszystkie jego pliki są gotowe jednocześnie. **Są dostępne przez 30 dni**, potem Snap4ID usuwa
je razem ze zleceniem. Dlatego pliki, które mają zostać, należy skopiować, a nie przechowywać same linki.

## Jakie pliki

Dla zdjęcia do dowodu lub paszportu są to zwykle:

| Plik | Typ |
| --- | --- |
| główne zdjęcie | JPG |
| arkusz do druku z kilkoma kopiami | JPG |
| ten sam arkusz do druku | PDF |
| zdjęcie z przezroczystym tłem | PNG |

Zestaw i kody mogą różnić się między dokumentami i z czasem się rozszerzać. Nie należy zakładać stałej listy: trzeba
przejść po `artifacts`, jako klucza użyć `code`, a do wyświetlania `mimeType` i `title`. Podglądy i miniatury nigdy nie
są dostarczane.

## Co dostaje Państwa kod

Komponent React Native i skrypt dla serwisów wywołują `onCompleted`, gdy zlecenie jest opłacone **i** każdy plik ma
link; aplikacja natywna dostaje te same dane w wiadomości `job.completed`.

| Pole | Znaczenie |
| --- | --- |
| `jobId` | opłacone zlecenie |
| `orderCode` | sześć znaków, widocznych dla użytkownika i podawanych wsparciu |
| `artifacts[]` | wszystkie pliki zamówienia |
| `artifacts[].code` | kod pliku, taki sam dla każdego zdjęcia do tego dokumentu |
| `artifacts[].title` | tytuł w języku strony |
| `artifacts[].mimeType` | `image/jpeg`, `image/png` lub `application/pdf` |
| `artifacts[].filename` | bezpieczna nazwa pliku do zapisu (litery, cyfry, `_ . -`) |
| `artifacts[].url` | podpisany link do pobrania |
| `artifacts[].expiresAt` | kiedy link przestaje działać: 30 dni od utworzenia zlecenia |

```json
{
  "jobId": "eu-6f1c2b9e-3d4a-4b8f-9c2e-1a7d5e3f0b42",
  "orderCode": "7K3M9Q",
  "artifacts": [
    {
      "code": "photo-main",
      "title": "Zdjęcie do dowodu",
      "mimeType": "image/jpeg",
      "filename": "snap4id-photo.jpg",
      "url": "https://storage.googleapis.com/example-bucket/…/photo.jpg?GoogleAccessId=…&Expires=…&Signature=…",
      "expiresAt": "2026-12-24T12:00:00.000Z"
    }
  ]
}
```

`url` należy używać bez zmian: nie parsować, nie przepisywać, nie skracać i nie zakładać konkretnego hosta, bo może się
zmienić. Dziś jest to link Google Cloud Storage. Jeśli zapora lub proxy przepuszcza tylko wybrane hosty, należy dodać
`storage.googleapis.com`.

Dla tego samego zlecenia dane mogą przyjść **więcej niż raz**, na przykład po ponownym otwarciu zlecenia. Powtórzenie
musi być bezpieczne: należy je rozpoznawać po `jobId`.

## W aplikacji

Aplikacja zawsze dostaje wszystkie pliki, niezależnie od tego, co strona pokazuje na końcu. Pobiera je i przechowuje:

- **React Native:** wystarczy jedno wywołanie w `onCompleted`:
  [pliki w komponencie](/pl/integrate/react-native/details/#pliki).
- **Dowolna aplikacja natywna:** pobranie każdego `url`: [iOS](/pl/integrate/native-app/ios/#zapisanie-plików),
  [Android](/pl/integrate/native-app/android/#zapisanie-plików).

Jeśli aplikacja zostanie przerwana przed zapisaniem plików, zostaną dostarczone ponownie przy kolejnym uruchomieniu:
[zamknięcie i powrót](/pl/how-it-works/delivery-and-recovery/#w-aplikacji).

## W serwisie internetowym

Użytkownik pobiera pliki na stronie Snap4ID. Państwa strona dostaje `onCompleted`: to dobry moment na komunikat „zdjęcie
gotowe”, ale [nigdy dowód płatności](/pl/integrate/web/security/#przeglądarka-nigdy-nie-decyduje).

Pliki mają być też u Państwa, na przykład na koncie użytkownika? Trzeba je skopiować [na swój serwer](#na-serwerze).

## Na serwerze

Zarówno aplikacja, jak i serwis mogą mieć pliki także na swoim serwerze. Potrzebne są dwie rzeczy, opisane w
[Państwa backend](/pl/backend/):

1. **Informacja, że zdjęcie jest opłacone:** zaraz po własnym odblokowaniu albo z podpisanego
   [webhooka `job.paid`](/pl/set-up-payments/webhooks/).
2. **Odczyt zlecenia** przez Partner API i [skopiowanie plików](/pl/backend/#skopiowanie-plików).

:::tip[Następny krok]
[Zamknięcie i powrót](/pl/how-it-works/delivery-and-recovery/): co się dzieje, gdy użytkownik wyjdzie w połowie.
:::
