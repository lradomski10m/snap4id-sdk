import { useState, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './ui';

const ACTION_WIDTH = 88;

/**
 * Swipe a row left to reveal a Delete button (the usual iOS pattern), built on React Native's own PanResponder so the
 * example needs no gesture library. `testID` names the Delete button (`delete-<testID>`).
 */
export function SwipeRow(props: { testID: string; onDelete(): void; children: ReactNode }) {
  // Built once: the responder's callbacks only touch these two (state, not refs, so render never reads a ref).
  const [{ x, pan, settle }] = useState(() => {
    const value = new Animated.Value(0);
    let open = false;
    const to = (target: number) => {
      open = target !== 0;
      Animated.spring(value, { toValue: target, useNativeDriver: true, bounciness: 0 }).start();
    };
    const from = () => (open ? -ACTION_WIDTH : 0);
    const responder = PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderMove: (_e, g) => value.setValue(Math.max(-ACTION_WIDTH, Math.min(0, from() + g.dx))),
      onPanResponderRelease: (_e, g) => to(from() + g.dx < -ACTION_WIDTH / 2 ? -ACTION_WIDTH : 0),
      onPanResponderTerminate: () => to(from()),
    });
    return { x: value, pan: responder, settle: to };
  });

  return (
    <View>
      <Pressable
        testID={`delete-${props.testID}`}
        accessibilityRole="button"
        style={styles.action}
        onPress={() => {
          settle(0);
          props.onDelete();
        }}
      >
        <Text style={styles.label}>Delete</Text>
      </Pressable>
      <Animated.View
        testID={props.testID}
        style={[styles.row, { transform: [{ translateX: x }] }]}
        {...pan.panHandlers}
      >
        {props.children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { backgroundColor: '#fff' },
  action: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: ACTION_WIDTH,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
