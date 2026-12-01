---
title: Własny kod sklepu
description: Zakup w sklepie realizowany własnym kodem aplikacji, z zachowaniem potwierdzenia po odblokowaniu i odzyskiwania.
documents: [app-embed]
sourceHash: 'efc4912f0273'
sidebar:
  label: Własny kod sklepu
  order: 2
---

Wbudowany sklep (`purchases: 'built-in'`) obsługuje `expo-iap` za Państwa. Jeśli aplikacja ma już własny kod sklepu,
można przekazać obiekt, a komponent będzie go wywoływał:

```ts
createSnap4IdClient({
  partnerId: 'your-partner-id',
  purchases: {
    onPurchaseRequest,      // buy, bound to the page's paymentRef
    onConfirmPurchase,      // finish the purchase, after the unlock only
    getUnfinishedPurchases, // recovery after a kill
    getPendingPurchases,    // "Ask to Buy" / Play PENDING waiting for approval
    getPrice,               // the store price of the product the page names
  },
  onCompleted,
});
```

Strona pokazuje cenę Państwa produktu ze sklepu na przycisku zamówienia. Wskazuje produkt (identyfikator przekazany
Snap4ID dla tego sklepu), a komponent pyta Państwa `getPrice(productId)`: należy zwrócić `{ display_price,
amount_minor, currency }` ze sklepu albo `null`, gdy sklep nie ma ceny (strona nie pokaże wtedy ceny; `onError`
dostaje niekrytyczny `price_unavailable`). Bez `getPrice` strona nie pokazuje ceny.

```ts
async getPrice(productId) {
  const [product] = await fetchProducts({ skus: [productId], type: 'in-app' });
  if (!product) return null;
  return { display_price: product.displayPrice, amount_minor: toMinorUnits(product.price, product.currency), currency: product.currency };
},
```

## `onPurchaseRequest({ jobId, productId, paymentRef, storeBinding })`

Należy kupić `productId` z `storeBinding.appAccountToken` (App Store) lub `storeBinding.obfuscatedProfileId` (Google
Play) i zwrócić:

| Odpowiedź | Kiedy |
| --- | --- |
| `{ status: 'succeeded', transactionId, receipt, price? }` | kupiono; `receipt` to `{ kind: 'app-store', jws }` lub `{ kind: 'play', originalJson, signature }`; `price` = cena ze sklepu (`{ amount_minor, currency }`), jeśli znana |
| `{ status: 'pending', transactionId }` | oczekuje na zatwierdzenie |
| `{ status: 'cancelled' }` | użytkownik anulował |
| `{ status: 'failed', reason }` | błąd sklepu |

Wyjątek liczy się jako `failed` i jest zgłaszany do `onError` jako `purchase_callback_failed`.

## `onConfirmPurchase(receipt, { jobId, paymentRef, transactionId })`

Tu i **wyłącznie tu** należy zakończyć zakup (acknowledge / consume). Wywołanie następuje dopiero po odblokowaniu
zlecenia przez Snap4ID i ponownie po każdym uruchomieniu, dopóki nie zakończy się sukcesem: musi być idempotentne.

## Odzyskiwanie

- `getUnfinishedPurchases()` zwraca zakupy, które sklep nadal przechowuje jako niezakończone. Bez tego nie da się
  odzyskać zakupu dokonanego tuż przed przerwaniem aplikacji.
- `getPendingPurchases()` zwraca zakupy czekające na zatwierdzenie. Bez tego próba przerwana przy otwartym arkuszu
  sklepu pozostaje `pending` do 24 h (może zostać jeszcze zatwierdzona; ponowny zakup mógłby pobrać opłatę dwa razy).
- `client.purchaseUpdated(purchase)` zgłasza zakup rozstrzygnięty później (zatwierdzone „Zapytaj o zakup”); przechodzi
  on zwykłą ścieżkę odblokowania.

## RevenueCat i inne biblioteki zakupów

Potwierdzenie po odblokowaniu wymaga, aby transakcja pozostała niezakończona do `onConfirmPurchase`. Biblioteki, które
same kończą transakcje (domyślnie RevenueCat), to psują: RevenueCat należy uruchomić w **trybie obserwatora** albo
użyć wbudowanego sklepu. Działająca implementacja z `expo-iap` jest w repozytorium SDK:
[`examples/partner-app/src/app-purchases.ts`](https://github.com/lradomski10m/snap4id-sdk/blob/main/examples/partner-app/src/app-purchases.ts).

:::tip[Następny krok]
[Szczegóły komponentu](/pl/integrate/react-native/details/): polityka originów, Android, pliki i użytkownicy.
:::
