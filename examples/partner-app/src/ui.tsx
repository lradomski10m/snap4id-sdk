import { Pressable, StyleSheet, Text } from 'react-native';

/** Neutral building blocks: replace with your design system. */
export const colors = { text: '#1b1f23', muted: '#59636e', border: '#d0d7de', primary: '#1f5fbf', error: '#b42318' };

export function Button(props: { testID: string; label: string; onPress(): void; secondary?: boolean }) {
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      onPress={props.onPress}
      style={[styles.button, props.secondary ? styles.secondary : styles.primary]}
    >
      <Text style={[styles.label, props.secondary ? styles.secondaryLabel : null]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { borderRadius: 8, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center' },
  primary: { backgroundColor: colors.primary },
  secondary: { borderWidth: 1, borderColor: colors.primary },
  label: { color: '#fff', fontSize: 16, fontWeight: '600' },
  secondaryLabel: { color: colors.primary },
});
