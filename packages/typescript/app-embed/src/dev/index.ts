/**
 * `@snap4id-sdk/app-embed/dev`: DEVELOPMENT ONLY. A ready-made fake store for simulators and emulators, where no App
 * Store or Play account is available. Its receipts are fake (`kind: 'fake'`): only a Snap4ID test deployment or the
 * SDK's fake Snap4ID page accepts them, production refuses them. Import this module only behind `__DEV__` (see the
 * docs' "Fake store" page) so it stays out of release builds.
 */
import { Alert, Platform } from 'react-native';
import { FileJsonStorage } from '../adapters/file-json-storage';
import type { FakeDialogChoice, FakePurchaseDialog, JsonStore, PurchaseRequest } from '../core/ports';
import { FakeStore, type FakeStoreOptions } from '../testing/fake-store';

export { FakeStore, type FakeStoreOptions } from '../testing/fake-store';
export type { FakeDialogChoice, FakePurchaseDialog } from '../core/ports';

/** A native alert "Test purchase" with Buy / Pending / Fail / Cancel, one per purchase. */
export const alertPurchaseDialog: FakePurchaseDialog = {
  choose: (request: PurchaseRequest) =>
    new Promise<FakeDialogChoice>((resolve) => {
      Alert.alert(
        'Test purchase',
        `Product ${request.productId}`,
        [
          { text: 'Buy', onPress: () => resolve('succeed') },
          { text: 'Pending', onPress: () => resolve('pending') },
          { text: 'Fail', onPress: () => resolve('fail') },
          { text: 'Cancel', style: 'cancel', onPress: () => resolve('cancel') },
        ],
        { cancelable: false },
      );
    }),
};

export interface DevFakeStoreOptions extends FakeStoreOptions {
  /** How a purchase is answered; default `alertPurchaseDialog`. */
  dialog?: FakePurchaseDialog;
  /** Where the fake store keeps its transactions; default a `FileJsonStorage` (they survive an app restart). */
  store?: JsonStore;
}

/**
 * A `FakeStore` with the alert dialog and file storage. `blocksRebuyUntilFinished` defaults to the device store's
 * rule: on Android a bought product stays owned until it is finished (Play `ITEM_ALREADY_OWNED`), on iOS it does not.
 */
export function createDevFakeStore(options: DevFakeStoreOptions = {}): FakeStore {
  const { dialog = alertPurchaseDialog, store = new FileJsonStorage(), blocksRebuyUntilFinished, price } = options;
  return new FakeStore(dialog, store, undefined, undefined, {
    blocksRebuyUntilFinished: blocksRebuyUntilFinished ?? Platform.OS === 'android',
    ...(price === undefined ? {} : { price }),
  });
}
