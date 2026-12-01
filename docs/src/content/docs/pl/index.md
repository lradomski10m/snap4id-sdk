---
title: Czym jest osadzanie Snap4ID?
description: Przechwytywanie, przetwarzanie i dostarczanie zdjęć do dokumentów Snap4ID wewnątrz Państwa aplikacji mobilnej, z płatnością przez sklep z aplikacjami.
documents: [app-embed, embed-protocol, partner-api, purchase-verifier]
sourceHash: '66598aad7a9a'
sidebar:
  label: Czym jest osadzanie Snap4ID?
---

:::tip[Na początek]
- **Wypróbowanie od razu, bez konta:** [przykładowa aplikacja](/pl/try-it/) na Państwa komputerze (symulator iOS
  lub emulator Androida) z testową stroną Snap4ID i testowym sklepem. Bez zakupów.
- **Uruchomienie produkcyjne:** [identyfikator partnera](/pl/go-live/onboarding/) od Snap4ID, potem integracja z
  `https://snap4.id`.
- **Korzystają Państwo z agenta AI do programowania?** [Instalacja umiejętności Snap4ID](/pl/reference/agent-context/#instalacja-umiejętności).
:::

Snap4ID zamienia selfie w zdjęcie do dowodu osobistego lub paszportu spełniające wymagania (najpierw dokumenty
polskie: język `pl`, ceny w PLN). Dzięki osadzaniu cały proces Snap4ID działa **wewnątrz Państwa aplikacji**:
aplikacja wyświetla stronę Snap4ID w WebView, użytkownik płaci Państwu przez App Store lub Google Play, a gotowe
pliki trafiają z powrotem do aplikacji.

## Jak to działa

Współpracują trzy elementy: **WebView** w aplikacji wyświetla stronę Snap4ID, niewielki **mostek** przenosi
wiadomości między stroną a aplikacją, a aplikacja przeprowadza **zakup w sklepie**, gdy strona o to poprosi. Zakup
sprawdza następnie serwer, nigdy aplikacja, i zlecenie zostaje odblokowane.

```mermaid
flowchart LR
  subgraph phone[Telefon użytkownika]
    subgraph app[Państwa aplikacja]
      H[Kod hosta]
      W[WebView: strona Snap4ID]
      H <-->|wiadomości mostka| W
    end
  end
  S[(App Store / Google Play)]
  SV[Snap4ID]
  V{{Sprawdzenie zakupu:<br/>Snap4ID lub Państwo}}

  W <-->|HTTPS| SV
  H <-->|zakup + potwierdzenie| S
  H -.->|potwierdzenie| V
  V -->|odblokowanie zlecenia| SV
```

1. **Zdjęcie.** Aplikacja otwiera `https://snap4.id/embed/{partnerId}`. Strona robi lub wybiera zdjęcie i je
   przetwarza.
2. **Płatność.** Strona prosi aplikację o sprzedaż zdjęcia. Aplikacja przeprowadza zakup w sklepie, powiązany z
   referencją płatności strony.
3. **Odblokowanie.** Serwer sprawdza potwierdzenie zakupu i odblokowuje zlecenie: sprawdza je Snap4ID albo Państwo
   (na naszym serwerze weryfikatora lub we własnym backendzie).
4. **Dostarczenie.** Strona wysyła pliki do aplikacji, która je kopiuje. Państwa backend może też otrzymać
   podpisany webhook. Zob. [odbiór plików](/pl/how-it-works/receiving-files/).

„Kod hosta” to albo nasz **komponent React Native**, który robi wszystko powyższe za Państwa, albo własny kod w
dowolnej aplikacji natywnej (iOS, Android, Flutter) posługujący się protokołem mostka. Zob.
[wybór konfiguracji](/pl/choose-your-setup/).

## Kto za co odpowiada

| Element | Zadanie |
| --- | --- |
| **Państwa aplikacja** | Otwiera stronę na pełnym ekranie, obsługuje mostek, przeprowadza zakup w sklepie, przechowuje pliki |
| **Strona Snap4ID** | Interfejs użytkownika: zdjęcie, podgląd, przycisk zamówienia, ekran końcowy. Nie ma własnej ramki |
| **Snap4ID** | Przetwarza zdjęcie, przechowuje zlecenie przez 30 dni, podpisuje linki do plików |
| **Sklep** | Pobiera opłatę od użytkownika. **To Państwo są sprzedawcą (merchant of record)**: sklep płaci Państwu, a zwroty i regulamin należą do Państwa |
| **Sprawdzenie zakupu** | Snap4ID (z danymi Państwa sklepu) albo Państwo: nasz serwer weryfikatora lub własny backend przez [Partner API](/pl/reference/partner-api/) |

## Pakiety

| Pakiet | Działa w | Do czego |
| --- | --- | --- |
| `@snap4id-sdk/app-embed` | aplikacji React Native / Expo | `<Snap4IdFlow>`: WebView, mostek, sklep, odzyskiwanie, dostarczanie |
| `@snap4id-sdk/embed-protocol` | wszędzie | kontrakt mostka: typy, schematy JSON, skrypt pośredniczący (shim) |
| `@snap4id-sdk/partner-api` | backendzie Node | podpisany klient Partner API, weryfikator webhooka `job.paid` |
| `@snap4id-sdk/purchase-verifier` | backendzie Node | weryfikacja potwierdzeń App Store / Google Play, gotowy serwer weryfikatora |

Cały kod źródłowy SDK (pakiety, przykłady i ta dokumentacja) znajduje się w publicznym repozytorium GitHub [lradomski10m/snap4id-sdk](https://github.com/lradomski10m/snap4id-sdk).

Nowe pojęcia? Zob. [słowniczek](/pl/overview/glossary/). Korzystają Państwo z agenta programistycznego? Proszę
wskazać mu [`/llms.txt`](/llms.txt) i [kontekst dla agentów](/pl/reference/agent-context/).

:::tip[Następny krok]
[Wybór konfiguracji](/pl/choose-your-setup/): jak aplikacja hostuje stronę i kto sprawdza zakup.
:::
