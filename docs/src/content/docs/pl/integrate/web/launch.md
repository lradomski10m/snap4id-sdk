---
title: Testy i uruchomienie serwisu
description: Sprawdzenie serwisu z testową stroną Snap4ID, testy endpointu odblokowującego i lista kontrolna uruchomienia.
documents: [web-embed, partner-api]
sourceHash: '81532924be46'
sidebar:
  label: Testy i uruchomienie
next: false
---

## Testy na swoim komputerze

[Testowa strona Snap4ID](/pl/try-it/#uruchomienie-testowej-strony-snap4id) działa także z Państwa serwisem, bez konta. Nie
robi zdjęć i nie pobiera pieniędzy; odgrywa kolejne kroki. Skrypt należy załadować z niej:

```html
<script src="http://localhost:8090/web-embed/v1.js" async></script>
<div data-snap4id="test-web-partner" data-unlock-url="/api/photo/unlock"></div>
```

| Identyfikator partnera | Co odgrywa |
| --- | --- |
| `test-web-partner` | odblokowują Państwo |
| `test-web-snap4id` | płaci użytkownik: **Pay (test)** lub **Pay, declined (test)** |
| `test-web-other-site` | serwisu nie ma na liście: `origin_not_allowed` |
| `test-web-unverified` | nie da się zweryfikować przeglądarki: `verification_failed` |

Przyjmuje serwisy pod `127.0.0.1` i `localhost`, na portach 8013 i 8014. Dla innego adresu należy uruchomić ją z własną
listą:

```sh
FAKE_SNAP4ID_WEB_ORIGINS=http://127.0.0.1:3000 npm run fake-page
```

Swój serwis należy otwierać pod `127.0.0.1`, a nie pod `localhost`, z którego pochodzi skrypt: przeglądarka traktuje je
wtedy jako dwa różne serwisy, tak jak w rzeczywistości.

**Państwa serwer** wywołuje testową stronę z `baseUrl: 'http://localhost:8090'` i testowym kluczem, który ona tworzy przy
pierwszym uruchomieniu: `.local/test-keys/partner.ed25519.private.pem` w folderze SDK, a identyfikator klucza jest w
pliku `key-ids.json` obok.

### Co sprawdzić

Gdy odblokowują Państwo:

- użytkownik z kredytem dostaje zdjęcie, a użytkownik bez kredytu odmowę (`403`);
- to samo żądanie wysłane dwa razy naraz zużywa jeden kredyt;
- zlecenie innego użytkownika jest odrzucane (`404`);
- żądanie z `Origin` innego serwisu jest odrzucane;
- zgubiona odpowiedź, a potem powtórzenie, zużywa jeden kredyt. Testowa strona potrafi celowo zawodzić: zob. „faults” w
  jej README, `tools/fake-snap4id-page/README.md` w SDK.

W obu wariantach: zamknąć okno w połowie i otworzyć je ponownie. Oraz [webhook](/pl/set-up-payments/webhooks/#testy),
jeśli jest używany.

## Testy na `https://snap4.id`

Z Państwa identyfikatorem partnera i testowym serwisem na liście. Gdy odblokowują Państwo, dla zdjęć, które nie mają być
rozliczane, należy użyć `environment: 'sandbox'`; Snap4ID musi to najpierw włączyć.

Należy przejść **cały proces raz na prawdziwym iPhonie i raz na telefonie z Androidem**: tam różnią się aparat i
płatność.

## Lista kontrolna uruchomienia

| # | Punkt | Dlaczego |
| --- | --- | --- |
| 1 | Każdy serwis, który pokazuje Snap4ID, jest na [Państwa liście](/pl/integrate/web/security/#dozwolone-adresy), z `www` i bez, jeśli używane są oba adresy | inne serwisy są odrzucane |
| 2 | [Nagłówki bezpieczeństwa](/pl/integrate/web/security/#nagłówki-bezpieczeństwa) przepuszczają Snap4ID | inaczej nic się nie załaduje albo nie zadziała aparat |
| 3 | Nic nie jest zapisywane jako opłacone na podstawie `onCompleted` | przeglądarce nie można ufać |
| 4 | [Zgoda](/pl/how-it-works/privacy-and-consent/) wynika z rzeczywistego wyboru użytkownika | analityka działa tylko przy `statistics: true` |
| 5 | [Pliki są skopiowane](/pl/backend/#skopiowanie-plików) na serwer, jeśli są potrzebne | linki przestają działać po **30 dniach** |
| 6 | Polityka prywatności wskazuje Snap4ID | przetwarza ono zdjęcie |

Gdy **odblokowują Państwo**, dodatkowo:

| # | Punkt | Dlaczego |
| --- | --- | --- |
| 7 | Endpoint sprawdza sesję, nagłówek `X-Snap4ID-Embed`, `Origin` oraz to, że zlecenie zapisano dla tego użytkownika | inne serwisy nie zużyją kredytu użytkownika, a kredyt nie opłaci cudzego zdjęcia |
| 8 | Kredyt jest rezerwowany przed wywołaniem odblokowania, a powtórzenie żądania jest bezpieczne ([przykład](/pl/integrate/web/your-backend/#sześć-kroków)) | żaden kredyt nie zostanie zużyty dwa razy ani stracony |
| 9 | Klucz prywatny jest tylko na serwerze | odblokowuje zdjęcia |
| 10 | `environment: 'production'` | `sandbox` służy tylko do testów |

:::tip[Następny krok]
[Kto za co odpowiada po uruchomieniu](/pl/go-live/responsibilities/). Coś nie działa?
[Rozwiązywanie problemów](/pl/help/troubleshooting/).
:::
