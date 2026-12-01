import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useClient } from '../../client-context';
import { confirmDeletePhoto } from '../../photo-actions';
import { PhotoTile } from '../../photo-tile';
import { findPhoto, type StoredPhoto } from '../../photos';
import { Button, colors } from '../../ui';

export default function PhotoScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const client = useClient();
  const router = useRouter();
  const [photo, setPhoto] = useState<StoredPhoto | null | undefined>();
  useEffect(() => {
    void findPhoto(client, jobId).then((found) => setPhoto(found ?? null));
  }, [client, jobId]);

  if (photo === undefined) return null;
  if (photo === null) {
    return (
      <SafeAreaView style={styles.screen}>
        <Text style={styles.meta}>This photo no longer exists.</Text>
      </SafeAreaView>
    );
  }
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text testID="photo-order-code" style={styles.title}>
          Order {photo.orderCode}
        </Text>
        {photo.files.map((file) => (
          <PhotoTile key={file.code} file={file} perform={(action, code) => client.files[action](photo.jobId, code)} />
        ))}
        <Button
          testID="delete-photo"
          label="Delete photo"
          secondary
          onPress={() => confirmDeletePhoto(client, photo.jobId, photo.orderCode, () => router.back())}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 16, gap: 16 },
  title: { fontSize: 18, fontWeight: '700', color: colors.text },
  meta: { padding: 16, color: colors.muted },
});
