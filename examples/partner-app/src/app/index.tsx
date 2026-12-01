import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useClient } from '../client-context';
import { errors } from '../errors';
import { confirmClearAll, confirmDeletePhoto } from '../photo-actions';
import { PhotoTile } from '../photo-tile';
import { usePhotos } from '../photos';
import { SwipeRow } from '../swipe-row';
import { Button, colors } from '../ui';

export default function HomeScreen() {
  const router = useRouter();
  const client = useClient();
  const photos = usePhotos(client);
  const [error, setError] = useState<string | null>(errors.current());
  useEffect(() => errors.subscribe(setError), []);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      {error ? (
        <Pressable testID="error-banner" onPress={() => errors.dismiss()} style={styles.banner}>
          <Text style={styles.bannerText}>{error}</Text>
        </Pressable>
      ) : null}
      <View style={styles.actions}>
        <Button testID="get-photo" label="Get your photo" onPress={() => router.push('/flow')} />
      </View>
      <View style={styles.headingRow}>
        <Text style={styles.heading}>My photos</Text>
        {photos && photos.length > 0 ? (
          <Pressable testID="clear-all" accessibilityRole="button" onPress={() => confirmClearAll(client)}>
            <Text style={styles.clear}>Clear all</Text>
          </Pressable>
        ) : null}
      </View>
      {photos && photos.length === 0 ? (
        <Text testID="photos-empty" style={styles.empty}>
          No photos yet.
        </Text>
      ) : (
        <FlatList
          testID="photos-list"
          data={photos ?? []}
          keyExtractor={(photo) => photo.jobId}
          renderItem={({ item }) => (
            <SwipeRow
              testID={`photo-swipe-${item.jobId}`}
              onDelete={() => confirmDeletePhoto(client, item.jobId, item.orderCode, () => undefined)}
            >
              <Pressable
                testID={`photo-row-${item.jobId}`}
                style={styles.row}
                onPress={() => router.push({ pathname: '/photo/[jobId]', params: { jobId: item.jobId } })}
              >
                <Text style={styles.rowTitle}>Order {item.orderCode}</Text>
                <Text style={styles.rowMeta}>{new Date(item.savedAt).toLocaleString()}</Text>
                <View style={styles.thumbs}>
                  {item.files.map((file) => (
                    <PhotoTile key={file.code} file={file} />
                  ))}
                </View>
              </Pressable>
            </SwipeRow>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  banner: { backgroundColor: '#fdecea', padding: 12 },
  bannerText: { color: colors.error, fontSize: 14 },
  actions: { padding: 16 },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16 },
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
  clear: { fontSize: 14, color: colors.error },
  empty: { padding: 16, color: colors.muted },
  row: { padding: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowTitle: { fontSize: 16, color: colors.text },
  thumbs: { flexDirection: 'row', gap: 8, paddingTop: 8 },
  rowMeta: { fontSize: 12, color: colors.muted },
});
