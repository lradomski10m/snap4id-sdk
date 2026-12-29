---
title: Prywatność i zgody
description: Co i jak długo jest przechowywane, jak zgoda na analitykę trafia z aplikacji lub serwisu na stronę i czyj regulamin akceptuje użytkownik.
documents: [app-embed, embed-protocol, web-embed]
sourceHash: '622c833612d9'
next: false
---

## Zgoda na analitykę pochodzi od Państwa

Osadzona strona nie pokazuje banera cookies. Analityka Snap4ID działa tylko wtedy, gdy to **Państwo** przekażą, że
użytkownik zgodził się na statystyki:

- `consent: { statistics: true }` należy przekazywać wyłącznie na podstawie rzeczywistego wyboru użytkownika;
- bez tego, albo przy `false`, analityka pozostaje wyłączona;
- jeśli użytkownik zmieni zdanie, gdy strona jest otwarta, należy przekazać nowy wybór;
- marketing nigdy nie jest używany na osadzonych stronach, niezależnie od przesłanej wartości.

## Zdjęcia i pliki

Zdjęcie, zlecenie i pliki są przechowywane w Snap4ID przez **30 dni**, a potem usuwane. Państwa polityka prywatności
powinna wskazywać Snap4ID jako usługę przetwarzającą zdjęcie.

Klucz prywatny pozostaje na Państwa serwerze. W aplikacji i na stronie internetowej nigdy nie ma żadnych sekretów.

## W aplikacji

- **Zgoda:** `<Snap4IdFlow consent={{ statistics }}>`; w aplikacji natywnej `consent` w wiadomości `hello`, a przy zmianie
  `consent.changed`.
- **Regulamin:** strona nie pokazuje własnego. Użytkownik akceptuje **Państwa** regulamin w aplikacji; musi on obejmować
  przetwarzanie zdjęcia przez Snap4ID oraz zakup w sklepie.
- **Potwierdzenia zakupu** trafiają wyłącznie na serwer, który je sprawdza: Snap4ID albo Państwa.
- **Logi:** log mostka udostępniany przez komponent (`onBridgeMessage`) nie zawiera potwierdzeń, sekretów sklepu ani
  podpisanych linków. Mimo to w buildach produkcyjnych nie należy go zapisywać.

## W serwisie internetowym

- **Zgoda:** opcja `consent`, a przy zmianie `setConsent` ([opcje](/pl/integrate/web/reference/#javascript)).
- **Regulamin:** gdy odblokowują Państwo, użytkownik akceptuje **Państwa** regulamin w Państwa serwisie; musi on
  obejmować przetwarzanie zdjęcia przez Snap4ID. Gdy użytkownik płaci Snap4ID, strona pokazuje regulamin Snap4ID, a
  Snap4ID wysyła e-mail o zamówieniu.
- **Pamięć przeglądarki:** skrypt nie zapisuje niczego w przeglądarce.

:::tip[Następny krok]
Początek integracji: [aplikacja mobilna](/pl/choose-your-setup/) albo [serwis internetowy](/pl/integrate/web/).
:::
