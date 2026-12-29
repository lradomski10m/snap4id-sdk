---
title: FAQ
description: Krótkie odpowiedzi na najczęstsze pytania partnerów - wspólne, o aplikacjach mobilnych i o serwisach internetowych.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api, web-embed]
sourceHash: 'e4020e252215'
---

## Wspólne

### Aplikacja mobilna czy serwis internetowy?

Działa jedno i drugie, także z jednym identyfikatorem partnera: [co je różni](/pl/overview/app-or-website/).

### Jak testować bez płacenia?

Z testową stroną Snap4ID na własnym komputerze: [wypróbowanie od razu](/pl/try-it/). Własna aplikacja:
[testowy sklep](/pl/test/fake-store/), a potem [Xcode](/pl/test/app-store/) i [testerzy licencji Play](/pl/test/google-play/).
Własny serwis: [testy i uruchomienie](/pl/integrate/web/launch/).

### Jak długo pliki są dostępne?

30 dni. Należy je [skopiować](/pl/backend/#skopiowanie-plików); linki przestają działać razem ze zleceniem.

### Czy można zmienić wygląd i teksty?

Tak, w pewnych granicach: [kolory i czcionkę](/pl/customize/theme/) oraz krótką listę [tekstów](/pl/customize/texts/).

### Co użytkownik widzi na końcu?

To zależy od wybranego [ekranu końcowego](/pl/customize/done-screen/): wszystkie pliki, tylko zdjęcie albo nic.

### Czy strona pokazuje baner cookies?

Nie. Analityka wynika z przekazanej przez Państwa zgody: [prywatność i zgody](/pl/how-it-works/privacy-and-consent/).

## Aplikacje mobilne

### Czy potrzebny jest React Native?

Nie. Stronę może pokazać dowolna aplikacja natywna (iOS, Android, Flutter) przez
[protokół mostka](/pl/reference/bridge-protocol/): zob. [dowolna aplikacja natywna](/pl/integrate/native-app/).

### Czy aplikacja wymaga serwera?

Nie. Gdy [zakupy sprawdza Snap4ID](/pl/set-up-payments/snap4id-checks/), przekazują Państwo dane sklepu jeden raz i nie
utrzymują żadnego serwera. Jest potrzebny tylko wtedy, gdy potwierdzenia sprawdzają Państwo sami.

### Czy aplikacja może sama zweryfikować potwierdzenie zakupu?

Nie. Aplikację można zmodyfikować, więc [zawsze decyduje serwer](/pl/how-it-works/payments-and-trust/).

### Kto jest sprzedawcą?

Państwo (merchant of record): użytkownik kupuje w Państwa aplikacji i akceptuje Państwa regulamin, sklep płaci Państwu,
a zwroty są po Państwa stronie.

### Dlaczego zakup musi pozostać niezakończony do odblokowania?

Aby przerwana aplikacja nie mogła go stracić:
[zakończenie po odblokowaniu](/pl/set-up-payments/store-purchases/#zakończenie-po-odblokowaniu).

### Czy można używać RevenueCat?

Tak, w **trybie obserwatora** (nie może sam kończyć transakcji), z
[własnym kodem sklepu](/pl/integrate/react-native/own-store/).

## Serwisy internetowe

### Czy potrzebny jest serwer?

Tylko wtedy, gdy zdjęcia [odblokowują Państwo](/pl/integrate/web/payments/#odblokowują-państwo) albo pliki mają trafiać
także do Państwa.

### Kto sprzedaje zdjęcie i kto wysyła e-mail?

Snap4ID, gdy użytkownik płaci Snap4ID: pokazuje wtedy także swój regulamin. Państwo, gdy to Państwo odblokowują zdjęcie.

### Czy ktoś inny może użyć naszego identyfikatora partnera w swoim serwisie?

Nie. Stronę mogą pokazywać tylko serwisy z [Państwa listy](/pl/integrate/web/security/#dozwolone-adresy). Adresy dodaje
Snap4ID.

### Czy można pokazać stronę we własnym oknie?

Tak: [własne okno](/pl/integrate/web/ways-to-show/#własne-okno).
