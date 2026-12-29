---
title: Zamknięcie i powrót
description: Co się dzieje, gdy użytkownik zamknie stronę w połowie, jak wraca do tego samego zdjęcia i dlaczego opłacone zdjęcie nigdy nie ginie.
documents: [app-embed, embed-protocol, web-embed]
sourceHash: '5e6d62babf57'
sidebar:
  label: Zamknięcie i powrót
---

Użytkownicy przełączają aplikacje, zamykają okna i przeładowują strony. W Snap4ID nic nie ginie: zlecenie istnieje **30
dni**, a otwiera je ponownie jego **identyfikator**.

- **Jeszcze nieopłacone:** użytkownik kontynuuje to samo zdjęcie.
- **Opłacone:** strona znowu pokazuje pliki i jeszcze raz informuje Państwa, że zdjęcie jest gotowe.
- **Zamknięte w trakcie płatności:** płatność, która się powiodła, nadal się liczy. Pliki czekają po ponownym otwarciu
  zlecenia.

Zapamiętać trzeba więc tylko identyfikator zlecenia. Dostają go Państwo zaraz po rozpoczęciu zdjęcia.

## W aplikacji

Aplikacja może zostać przerwana w dowolnym momencie, nawet między płatnością a plikami. Dlatego przechowuje niewielki
zapis swoich zleceń i zakupów, a **przy każdym uruchomieniu** kończy przerwaną pracę. Użytkownik nic nie musi robić.

- **Zakupy**, które sklep nadal zwraca jako niezakończone, są odblokowywane.
- **Opłacone zlecenia, których pliki nie są jeszcze zapisane**, są otwierane ponownie w tle i dostarczane.

[Komponent React Native](/pl/integrate/react-native/) robi jedno i drugie; wystarczy wywołać `client.start()` i
zamontować `<Snap4IdResume>`. Aplikacja natywna stosuje [te same zasady](/pl/integrate/native-app/#co-robi-host). Każdy
przypadek osobno: [gdy aplikacja zostanie przerwana](/pl/set-up-payments/store-purchases/#gdy-aplikacja-zostanie-przerwana).

Kilku użytkowników na jednym urządzeniu? Zlecenia i zakupy należy przechowywać osobno dla każdego zalogowanego
użytkownika (w komponencie: osobny `namespace` na użytkownika).

## W serwisie internetowym

| Użytkownik… | Co się dzieje |
| --- | --- |
| zamyka i otwiera ponownie, na tej samej stronie | kontynuuje to samo zdjęcie; skrypt je pamięta |
| przeładowuje stronę albo wraca na innym urządzeniu | zaczyna nowe zdjęcie, chyba że przekażą Państwo zapisany identyfikator zlecenia |
| otwiera ponownie po ukończeniu zdjęcia | zaczyna nowe zdjęcie |

Skrypt nie zapisuje niczego w przeglądarce, bo z jednego komputera korzystają różne osoby. Aby kontynuować po
przeładowaniu, należy zapisać identyfikator z `onJobCreated` przy użytkowniku i przekazać go jako `jobId` lub
`data-job-id`. Wszystkie przypadki, także kilka osób na jednej stronie:
[kontynuowanie zdjęcia](/pl/integrate/web/reference/#kontynuowanie-zdjęcia).

:::tip[Następny krok]
[Prywatność i zgody](/pl/how-it-works/privacy-and-consent/).
:::
