---
title: FAQ
description: Krótkie odpowiedzi na najczęstsze pytania partnerów.
documents: [app-embed, embed-protocol, purchase-verifier, partner-api]
sourceHash: '275efca97581'
sidebar:
  order: 2
---

## Czy potrzebny jest React Native?

Nie. Komponent React Native to jeden ze sposobów hostowania strony; dowolna aplikacja natywna (iOS, Android, Flutter)
może bezpośrednio zaimplementować [protokół mostka](/pl/reference/bridge-protocol/): zob.
[dowolna aplikacja natywna](/pl/integrate/native-app/).

## Czy potrzebny jest backend?

Nie. Gdy [zakupy sprawdza Snap4ID](/pl/set-up-payments/snap4id-checks/), przekazują Państwo Snap4ID dane
sklepu jeden raz i nie utrzymują żadnego serwera. Backend jest potrzebny tylko wtedy, gdy potwierdzenia mają być
sprawdzane po Państwa stronie.

## Czy aplikacja może sama zweryfikować potwierdzenie zakupu?

Nie. Potwierdzenia są sprawdzane na serwerze (Snap4ID lub Państwa), nigdy w aplikacji: aplikację można
zmodyfikować, więc sprawdzenie w niej niczego by nie dowodziło.

## Kto jest sprzedawcą?

Państwo (merchant of record): użytkownik kupuje w Państwa aplikacji, sklep płaci Państwu, a zwroty są po Państwa
stronie.

## Dlaczego zakup musi pozostać niezakończony do odblokowania?

Jeśli aplikacja zostanie przerwana między zakończeniem zakupu a odblokowaniem, sklep już go nie zwróci i nie da się
udowodnić płatności. Niezakończony zakup zostaje odnaleziony przy kolejnym uruchomieniu i odblokowany.

## Czy można używać RevenueCat?

Tak, w **trybie obserwatora** (nie może sam kończyć transakcji), z [własnym kodem sklepu](/pl/integrate/react-native/own-store/).

## Co widzi użytkownik po zapłacie?

To zależy od wybranego [ekranu końcowego](/pl/customize/done-screen/): wszystkie pliki, tylko zdjęcie albo nic (pliki
pokazuje Państwa interfejs). Aplikacja zawsze otrzymuje wszystkie pliki.

## Jak długo pliki są dostępne?

30 dni. Należy je skopiować; linki wygasają razem ze zleceniem.

## Czy można zmienić wygląd i teksty?

Tak, w pewnych granicach: [tokeny motywu](/pl/customize/theme/) i krótka lista [tekstów](/pl/customize/texts/).

## Czy strona pokazuje banery cookies lub własny regulamin?

Nie. Analityka wynika ze zgody przekazanej przez aplikację, a Państwa regulamin obejmuje Snap4ID. Zob.
[prywatność i zgody](/pl/how-it-works/privacy-and-consent/).

## Jak testować bez płacenia?

[Testowy sklep](/pl/test/fake-store/) z [testową stroną Snap4ID](/pl/test/fake-store/#testowa-strona-snap4id) z SDK, pliki konfiguracji StoreKit w
[Xcode](/pl/test/app-store/) i [testerzy licencji Play](/pl/test/google-play/).
