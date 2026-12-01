import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from './ui';

/** Shown instead of the app when the build-time settings are invalid (see README "Settings"). */
export function ConfigErrorScreen({ problems }: { problems: string[] }) {
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} testID="config-error">
        <Text style={styles.title}>Configuration error</Text>
        {problems.map((problem) => (
          <Text key={problem} style={styles.problem}>
            {problem}
          </Text>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 16, gap: 8 },
  title: { fontSize: 20, fontWeight: '700', color: colors.error },
  problem: { fontSize: 14, color: colors.text },
});
