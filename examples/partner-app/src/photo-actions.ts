import { Alert } from 'react-native';

/**
 * Removing photos from this device: the local records and the stored files only, never a server call (the job and its
 * files stay on Snap4ID until they expire). The two client methods used are named structurally on purpose.
 */
export interface PhotoRemover {
  deleteJob(jobId: string): Promise<void>;
  clearAllData(): Promise<void>;
}

/** Asks first, then runs `remove`; a failure is shown rather than swallowed. */
function confirmThenRemove(title: string, message: string, remove: () => Promise<void>, done?: () => void): void {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete',
      style: 'destructive',
      onPress: () =>
        remove().then(done, (error: unknown) =>
          Alert.alert('Could not delete', error instanceof Error ? error.message : 'Please try again.'),
        ),
    },
  ]);
}

export const confirmDeletePhoto = (client: PhotoRemover, jobId: string, orderCode: string, done: () => void): void =>
  confirmThenRemove(
    'Delete this photo?',
    `Order ${orderCode} is removed from this device.`,
    () => client.deleteJob(jobId),
    done,
  );

export const confirmClearAll = (client: PhotoRemover): void =>
  confirmThenRemove('Delete all photos?', 'Every photo and unfinished order is removed from this device.', () =>
    client.clearAllData(),
  );
