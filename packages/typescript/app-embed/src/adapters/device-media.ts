import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import type { MediaPort } from '../core';

/** Native save to the photo library (add-only permission) and the system share sheet. */
export class DeviceMedia implements MediaPort {
  async saveToLibrary(localUri: string, _mimeType: string): Promise<void> {
    const permission = await MediaLibrary.requestPermissionsAsync(true);
    if (!permission.granted) {
      throw new Error('Permission to save to the photo library was denied.');
    }
    await MediaLibrary.Asset.create(localUri);
  }

  async share(localUri: string, mimeType: string): Promise<void> {
    if (!(await Sharing.isAvailableAsync())) {
      throw new Error('Sharing is not available on this device.');
    }
    await Sharing.shareAsync(localUri, { mimeType });
  }
}
