---
title: Kto za co odpowiada po uruchomieniu
description: Co prowadzi i za co odpowiada Snap4ID, a co pozostaje po Państwa stronie - najpierw dla wszystkich, potem dla aplikacji mobilnych i serwisów internetowych.
documents: [app-embed, partner-api, web-embed]
sourceHash: '8bdab3850002'
sidebar:
  label: Kto za co odpowiada
---

## Dla wszystkich

| Obszar | Snap4ID | Państwo |
| --- | --- | --- |
| **Strona i przetwarzanie** | prowadzi stronę, przetwarza zdjęcia, przechowuje zlecenia i pliki przez 30 dni | kopiują pliki, które mają zostać; aktualizują używane pakiety npm |
| **Wsparcie użytkowników** | druga linia: odpowiada Państwu na podstawie kodu zamówienia | pierwsza linia dla Państwa użytkowników |
| **Prywatność** | przetwarza zdjęcia jako Państwa podmiot przetwarzający | polityka prywatności wskazuje Snap4ID |
| **Webhooki** | dostarcza `job.paid` co najmniej raz przez 72 godziny | weryfikują, deduplikują, szybko odpowiadają; przy zakończeniu współpracy proszą o wyłączenie |
| **Klucze** | unieważnia klucz na prośbę | chronią klucz prywatny i [wymieniają go](/pl/backend/#państwa-klucze) |

## W aplikacji

| Obszar | Snap4ID | Państwo |
| --- | --- | --- |
| **Sprawdzanie zakupów** | gdy sprawdza Snap4ID: sprawdza potwierdzenia na podstawie danych Państwa sklepu, przechowuje swój klucz podpisujący | gdy sprawdzają Państwo (nasz serwer weryfikatora lub własny backend): sprawdzają potwierdzenia, przechowują swój klucz Ed25519, wywołują Partner API |
| **Dane sklepu** | wprowadza przekazane zmiany (nowe lub wycofane produkty, nowa aplikacja, klucz Play) | informują Snap4ID przed wydaniem nowego identyfikatora produktu; wycofane identyfikatory pozostają na liście 30 dni |
| **Płatności** | nigdy nie obciąża Państwa użytkowników; udostępnia pliki po odblokowaniu | są sprzedawcą: sklep płaci Państwu |
| **Zwroty** | | po Państwa stronie. App Store: użytkownik zgłasza się do Apple; Google Play: Play Console lub Play Developer API. Zawsze zwracają `duplicate_purchase` |
| **Regulamin** | | Państwa regulamin obejmuje Snap4ID i zakup |
| **Okna sandbox** | otwiera i zamyka je na prośbę | proszą o nie przed App Review i testami na produkcji |

## W serwisie internetowym

| Obszar | Snap4ID | Państwo |
| --- | --- | --- |
| **Dozwolone adresy** | prowadzi listę, na prośbę dodaje i usuwa adresy | informują Snap4ID przed użyciem nowego adresu |
| **Odblokowują Państwo** | udostępnia pliki po Państwa podpisanym odblokowaniu | decydują, kto dostaje zdjęcie; płatności, zwroty i regulamin są po Państwa stronie |
| **Użytkownik płaci Snap4ID** | jest sprzedawcą: przyjmuje płatność, pokazuje swój regulamin, wysyła e-mail o zamówieniu | udział określa umowa partnerska |

## Kontakt ze wsparciem

Należy podać **kod zamówienia** (6 znaków, widoczny na końcu i przekazywany w `onCompleted`), identyfikator zlecenia, a
przy wywołaniach Partner API `requestId` błędu. Przy zakupie w aplikacji także `paymentRef`. Nigdy nie należy wysyłać
potwierdzeń zakupu, kluczy ani pełnych podpisanych linków.

:::tip[Następny krok]
Warto mieć pod ręką [rozwiązywanie problemów](/pl/help/troubleshooting/) i [FAQ](/pl/help/faq/).
:::
