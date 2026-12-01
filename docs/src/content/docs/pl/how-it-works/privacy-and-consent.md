---
title: Prywatność i zgody
description: Co zbiera osadzona strona, jak zgoda na analitykę trafia z aplikacji na stronę i co musi obejmować Państwa regulamin.
documents: [app-embed, embed-protocol]
sourceHash: '99ceafe4297e'
sidebar:
  order: 5
---

## Zgoda na analitykę pochodzi z aplikacji

Osadzona strona nie pokazuje własnego banera cookies ani okna zgód. Analityka Snap4ID działa tylko wtedy, gdy
**Państwa aplikacja** poinformuje, że użytkownik zgodził się na statystyki:

- `hello` hosta zawiera `consent: { statistics: true }` wyłącznie na podstawie rzeczywistego wyboru użytkownika w
  aplikacji;
- brak lub `false` ⇒ analityka pozostaje wyłączona;
- jeśli użytkownik zmieni wybór w trakcie sesji, należy wysłać `consent.changed`;
- marketing nigdy nie jest używany na osadzonych stronach, niezależnie od przesłanej wartości.

Z komponentem React Native: `<Snap4IdFlow consent={{ statistics }}>`, aktualizowane przy zmianie stanu zgód.

## Regulamin i polityka prywatności

Snap4ID nie pokazuje na osadzonej stronie własnego regulaminu: użytkownik akceptuje **Państwa** regulamin w
aplikacji. Musi on obejmować przetwarzanie zdjęcia użytkownika przez Snap4ID oraz zakup w sklepie. Polityka
prywatności wskazuje Snap4ID jako usługę przetwarzającą zdjęcie.

## Gdzie co zostaje

- Zdjęcie i zlecenie są przechowywane w Snap4ID przez **30 dni**, a następnie usuwane razem z linkami do plików.
- Potwierdzenia zakupu trafiają wyłącznie do miejsca ich sprawdzenia (weryfikator Snap4ID, Państwa serwer weryfikatora lub Państwa backend); log
  mostka udostępniany przez komponent (`onBridgeMessage`) jest zanonimizowany: bez potwierdzeń, sekretów sklepu i
  parametrów podpisanych linków. W buildach produkcyjnych logów mostka nie należy zapisywać trwale.
- Klucz prywatny Partner API pozostaje na Państwa backendzie. W aplikacji nigdy nie ma żadnych sekretów.

:::tip[Następny krok]
Integracja: [komponent React Native](/pl/integrate/react-native/) lub [dowolna aplikacja natywna](/pl/integrate/native-app/).
:::
