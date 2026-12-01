import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { PhotoFile } from './photos';
import { Button, colors } from './ui';

const isImage = (file: PhotoFile): boolean => file.mimeType.startsWith('image/');

/** One delivered file: the image itself, or a PDF tile; with `actions`, Save (images only) and Share. */
export function PhotoTile(props: {
  file: PhotoFile;
  perform?: (action: 'save' | 'share', code: string) => Promise<void>;
}) {
  const { file, perform } = props;
  const actions = perform !== undefined;
  const [status, setStatus] = useState<{ text: string; ok: boolean } | null>(null);
  const run = (action: 'save' | 'share', done: string) => () => {
    perform?.(action, file.code).then(
      () => setStatus(action === 'save' ? { text: done, ok: true } : null),
      () => setStatus({ text: `Could not ${action} this file.`, ok: false }),
    );
  };
  return (
    <View testID={`tile-${file.code}`} style={styles.tile}>
      {isImage(file) ? (
        <Image
          testID={`tile-image-${file.code}`}
          source={{ uri: file.uri }}
          style={actions ? styles.image : styles.thumb}
          resizeMode="contain"
        />
      ) : (
        <View testID={`tile-pdf-${file.code}`} style={[actions ? styles.image : styles.thumb, styles.pdf]}>
          <Text style={styles.pdfText}>PDF</Text>
        </View>
      )}
      {actions ? <Text style={styles.caption}>{file.title}</Text> : null}
      {actions ? (
        <View style={styles.actions}>
          {isImage(file) ? (
            <Button testID={`save-${file.code}`} label="Save" secondary onPress={run('save', 'Saved.')} />
          ) : null}
          <Button testID={`share-${file.code}`} label="Share" onPress={run('share', '')} />
        </View>
      ) : null}
      {status ? (
        <Text testID={`status-${file.code}`} style={{ color: status.ok ? colors.muted : colors.error }}>
          {status.text}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { gap: 8 },
  thumb: { width: 72, height: 72, backgroundColor: '#f3f4f6' },
  image: { width: '100%', aspectRatio: 1, backgroundColor: '#f3f4f6' },
  pdf: { alignItems: 'center', justifyContent: 'center' },
  pdfText: { fontSize: 28, fontWeight: '700', color: colors.muted },
  caption: { color: colors.text },
  actions: { flexDirection: 'row', gap: 8 },
});
