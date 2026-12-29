---
title: Aplikacja mobilna czy serwis internetowy
description: Co jest takie samo w obu formach osadzania Snap4ID, a co je różni - jak pokazuje się stronę, kto przyjmuje płatność i co trzeba zbudować.
documents: [app-embed, web-embed]
sourceHash: 'a7bd9eea7507'
---

Samo robienie zdjęcia wygląda wszędzie tak samo: ta sama strona Snap4ID robi zdjęcie i je przetwarza. Różni się to, co
jest wokół niej.

| | Aplikacja mobilna | Serwis internetowy |
| --- | --- | --- |
| **Jak pokazuje się stronę** | w WebView, na pełnym ekranie | w ramce (iframe): w naszym oknie, w treści strony albo w Państwa własnym oknie |
| **Kto przyjmuje płatność** | użytkownik płaci Państwu przez App Store lub Google Play | odblokowują Państwo zdjęcie według własnej zasady albo użytkownik płaci Snap4ID na stronie |
| **Kto odblokowuje zdjęcie** | Snap4ID po sprawdzeniu zakupu w sklepie albo Państwa serwer | Państwa serwer albo Snap4ID, gdy użytkownik mu zapłaci |
| **Co trzeba zbudować** | jeden ekran z naszym komponentem React Native albo kod hosta w aplikacji natywnej; jeden produkt w każdym sklepie | jeden skrypt i jeden `<div>`; jeden endpoint, jeśli odblokowują Państwo |
| **Czy potrzebny jest serwer?** | tylko gdy zakupy sprawdzają Państwo albo pliki mają tam trafić | tylko gdy odblokowują Państwo albo pliki mają tam trafić |
| **Dokąd trafiają pliki** | do aplikacji | użytkownik pobiera je na stronie |
| **Czyj regulamin** | Państwa | Państwa; Snap4ID, gdy użytkownik płaci Snap4ID |

## Wspólne dla obu

- Jeden identyfikator partnera i jedno miejsce, w którym Snap4ID trzyma Państwa ustawienia. Można mieć i aplikację,
  i serwis.
- Państwa [kolory i teksty](/pl/customize/theme/) na stronie.
- Zdjęcia i pliki są przechowywane w Snap4ID przez **30 dni**.
- Serwer może [odczytać zdjęcie i skopiować jego pliki](/pl/backend/) oraz dostać
  [webhook](/pl/set-up-payments/webhooks/), gdy zdjęcie zostanie opłacone.

## Co wybrać?

- **Użytkownicy instalują Państwa produkt ze sklepu:** aplikacja mobilna.
- **Użytkownicy korzystają z przeglądarki**, na komputerze lub telefonie: serwis internetowy. Aparat działa w obu
  przypadkach.

:::tip[Następny krok]
[Wypróbowanie od razu](/pl/try-it/), bez konta. Albo początek integracji: [aplikacja mobilna](/pl/choose-your-setup/),
[serwis internetowy](/pl/integrate/web/).
:::
