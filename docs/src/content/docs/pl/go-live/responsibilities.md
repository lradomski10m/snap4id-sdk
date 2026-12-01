---
title: Kto za co odpowiada po uruchomieniu
description: Co prowadzi i za co odpowiada Snap4ID, a co pozostaje po Państwa stronie jako sprzedawcy - zwroty, wsparcie, regulamin i klucze.
documents: [app-embed, partner-api]
sourceHash: '10426f157f58'
sidebar:
  label: Kto za co odpowiada
  order: 2
---

| Obszar | Snap4ID | Państwo |
| --- | --- | --- |
| **Strona i przetwarzanie** | prowadzi stronę, przetwarza zdjęcia, przechowuje zlecenia i pliki przez 30 dni | aktualizują SDK; kopiują pliki, które mają zostać |
| **Sprawdzanie zakupów** | gdy sprawdza Snap4ID: sprawdza potwierdzenia na podstawie danych Państwa sklepu, przechowuje swój klucz podpisujący | gdy sprawdzają Państwo (nasz serwer weryfikatora lub własny backend): sprawdzają potwierdzenia, przechowuje Państwa klucz Ed25519, wywołuje Partner API |
| **Dane sklepu** | wprowadza przekazane zmiany (nowe lub wycofane produkty, nowa aplikacja, klucz Play) | informują Snap4ID przed wydaniem nowego identyfikatora produktu; wycofane identyfikatory pozostają na liście 30 dni |
| **Płatności** | nigdy nie obciąża Państwa użytkowników; udostępnia pliki po odblokowaniu | są sprzedawcą: sklep płaci Państwu |
| **Zwroty** | | po Państwa stronie. App Store: użytkownik zgłasza się do Apple; Google Play: Play Console lub Play Developer API. Zawsze zwracają `duplicate_purchase` |
| **Wsparcie użytkowników** | druga linia: odpowiada Państwu na podstawie kodu zamówienia | pierwsza linia dla Państwa użytkowników |
| **Regulamin i prywatność** | przetwarza zdjęcia jako Państwa podmiot przetwarzający | Państwa regulamin obejmuje Snap4ID i zakup; polityka prywatności wskazuje Snap4ID |
| **Okna sandbox** | otwiera i zamyka je na prośbę | proszą o nie przed App Review i testami na produkcji |
| **Webhooki** | dostarcza `job.paid` co najmniej raz przez 72 godziny | weryfikują, deduplikują, szybko odpowiadają; przy zakończeniu współpracy proszą o wyłączenie |
| **Klucze** | unieważnia klucz na prośbę | rotacja: rejestracja nowego klucza, przełączenie, prośba o unieważnienie starego |

## Kontakt ze wsparciem

Należy podać **kod zamówienia** (6 znaków, na ekranie końcowym i w `job.completed`), identyfikator zlecenia,
`paymentRef`, a przy wywołaniach Partner API `requestId` błędu. Nigdy nie należy wysyłać potwierdzeń zakupu, kluczy
ani pełnych podpisanych linków.

:::tip[Następny krok]
Warto mieć pod ręką [rozwiązywanie problemów](/pl/help/troubleshooting/) i [FAQ](/pl/help/faq/).
:::
