---
title: Płatność i odblokowanie
description: Zdjęcie zawsze odblokowuje serwer, nigdy aplikacja ani przeglądarka - kto przyjmuje płatność w aplikacji mobilnej i w serwisie internetowym oraz co Snap4ID sprawdza przy każdym odblokowaniu.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api, web-embed]
sourceHash: '3aedc7dbfcad'
sidebar:
  label: Płatność i odblokowanie
---

Dopóki zdjęcie nie jest opłacone lub przyznane, użytkownik widzi tylko podgląd. **Odblokowanie** oznacza zlecenie jako
opłacone i udostępnia pliki.

**Zdjęcie zawsze odblokowuje serwer, nigdy aplikacja ani przeglądarka.** Każdy może zmienić to, co działa na jego
własnym telefonie lub komputerze, więc informacja „opłacone” stamtąd niczego nie dowodzi.

Odblokowanie to żądanie do Snap4ID podpisane kluczem prywatnym. Kto je wysyła, zależy od konfiguracji, ale Snap4ID za
każdym razem sprawdza to samo:

- podpis należy do Państwa i zlecenie też;
- referencję płatności wydano dla tego zlecenia, na tej platformie (iOS, Android lub serwis internetowy);
- ta sama płatność nie odblokowała wcześniej innego zdjęcia (inaczej `transaction_already_used`);
- zlecenia nie opłacono już inną płatnością (inaczej `already_paid`).

Odblokowanie można bezpiecznie powtórzyć: ta sama płatność dla tego samego zlecenia daje tę samą odpowiedź.

## W aplikacji

Użytkownik płaci **Państwu**, przez App Store lub Google Play. To Państwo są sprzedawcą (merchant of record). Sklep
podpisuje potwierdzenie zakupu, serwer je sprawdza, a potem odblokowuje zdjęcie:

| | Sprawdza Snap4ID | Nasz serwer weryfikatora | Własny backend |
| --- | --- | --- | --- |
| **Kto sprawdza potwierdzenie** | Snap4ID | gotowy serwer, który uruchamiają Państwo | Państwa kod |
| **Do zbudowania** | nic | tylko konfiguracja | endpoint |
| **Sprzedawca** | Państwo | Państwo | Państwo |

Co wybrać: [wybór konfiguracji aplikacji](/pl/choose-your-setup/). Jak to działa w szczegółach:
[zakupy w sklepie](/pl/set-up-payments/store-purchases/).

## W serwisie internetowym

Są dwa sposoby. Snap4ID ustawia jeden dla Państwa konta; przeglądarka nie może tego zmienić.

| | Odblokowują Państwo | Użytkownik płaci Snap4ID |
| --- | --- | --- |
| **Kiedy wybrać** | zdjęcie jest częścią tego, co Państwo sprzedają, np. kursu | sprzedaż zdjęć bez zajmowania się płatnościami |
| **Co decyduje** | Państwa serwer, według własnej zasady | płatność na stronie: karta, Apple Pay, Google Pay lub BLIK |
| **Sprzedawca** | Państwo | Snap4ID; Państwa udział określa umowa partnerska |
| **Cena na stronie** | brak | cena z cennika Snap4ID |
| **Do zbudowania** | [jeden endpoint](/pl/integrate/web/your-backend/) | po stronie serwera nic, chyba że pliki mają tam trafić |

Więcej o obu: [płatności w serwisie](/pl/integrate/web/payments/).

:::tip[Następny krok]
[Odbiór plików](/pl/how-it-works/receiving-files/): co dostają Państwo i użytkownik oraz na jak długo.
:::
