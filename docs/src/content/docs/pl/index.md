---
title: Czym jest osadzanie Snap4ID?
description: Użytkownicy robią zdjęcie do dowodu lub paszportu w Państwa aplikacji mobilnej lub serwisie internetowym, bez ich opuszczania.
documents: [app-embed, embed-protocol, partner-api, purchase-verifier, web-embed]
sourceHash: '7670d138ad49'
sidebar:
  label: Czym jest osadzanie Snap4ID?
---

Snap4ID zamienia selfie w zdjęcie do dowodu osobistego lub paszportu spełniające wymagania (najpierw dokumenty
polskie: język `pl`, ceny w PLN). Dzięki osadzaniu użytkownicy robią to bez opuszczania **Państwa aplikacji
mobilnej** lub **serwisu internetowego**.

```mermaid
flowchart LR
  Y[Państwa aplikacja<br/>lub serwis] -->|otwiera| P[Strona Snap4ID:<br/>robienie zdjęcia]
  P --> U{Opłacone lub przyznane?<br/>Odblokowuje serwer}
  U --> F[Pliki dla użytkownika<br/>i dla Państwa]
```

1. **Otwarcie.** Aplikacja lub serwis pokazuje stronę Snap4ID. Nie trzeba budować żadnych ekranów do robienia zdjęć.
2. **Zdjęcie.** Użytkownik robi lub wybiera zdjęcie, a Snap4ID przygotowuje z niego zdjęcie do dokumentu.
3. **Płatność lub odblokowanie.** Użytkownik płaci albo to Państwo decydują, że zdjęcie mu się należy. Potem odblokowuje
   je serwer.
4. **Pliki.** Użytkownik dostaje zdjęcie i arkusz do druku. Pliki mogą też trafić do Państwa.

## Od czego zacząć

| | Aplikacja mobilna | Serwis internetowy |
| --- | --- | --- |
| **Wypróbowanie bez konta** | [przykładowa aplikacja](/pl/try-it/#aplikacja-mobilna) | [demonstracyjny serwis](/pl/try-it/#serwis-internetowy) |
| **Co trzeba dodać** | nasz komponent React Native albo WebView w dowolnej aplikacji natywnej | jeden skrypt i jeden `<div>` |
| **Kto przyjmuje płatność** | Państwo, przez App Store lub Google Play | Państwo albo Snap4ID |
| **Początek integracji** | [wybór konfiguracji aplikacji](/pl/choose-your-setup/) | [dodanie do serwisu](/pl/integrate/web/) |

Nie wiadomo, co wybrać? [Aplikacja mobilna czy serwis](/pl/overview/app-or-website/). Do uruchomienia na
`https://snap4.id` potrzebny jest [identyfikator partnera](/pl/go-live/onboarding/).

Korzystają Państwo z agenta AI do programowania?
[Instalacja umiejętności Snap4ID](/pl/reference/agent-context/#instalacja-umiejętności); można też wskazać mu
[`/llms.txt`](/llms.txt).

## Pakiety

| Pakiet | Działa w | Do czego |
| --- | --- | --- |
| `@snap4id-sdk/app-embed` | Państwa aplikacji React Native / Expo | komponent, który pokazuje stronę, sprzedaje zdjęcie i dostarcza pliki |
| `@snap4id-sdk/embed-protocol` | dowolnej aplikacji natywnej | wiadomości między stroną a aplikacją |
| `@snap4id-sdk/purchase-verifier` | serwerze Node | sprawdzanie potwierdzeń App Store i Google Play (aplikacje mobilne) |
| `@snap4id-sdk/web-embed` | Państwa serwisie | skrypt jako pakiet npm oraz komponent React |
| `@snap4id-sdk/partner-api` | serwerze Node | odblokowanie i odczyt zdjęć, weryfikacja webhooków |

Kod źródłowy pakietów, przykładów i tej dokumentacji jest w publicznym repozytorium GitHub
[lradomski10m/snap4id-sdk](https://github.com/lradomski10m/snap4id-sdk).

:::tip[Następny krok]
[Aplikacja mobilna czy serwis](/pl/overview/app-or-website/): różnice obok siebie.
:::
