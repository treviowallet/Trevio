import { useEffect } from 'react';
import { StyleSheet, type ColorValue } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors } from '../tokens';

export type CaretProps = {
  height: number;
  width?: number;
  color?: ColorValue;
};

/** Text caret with a soft (eased, not hard on/off) blink. */
export function Caret({ height, width = 1.5, color = colors.primary }: CaretProps) {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) return;
    opacity.set(
      withRepeat(withTiming(0.15, { duration: 560, easing: Easing.inOut(Easing.quad) }), -1, true),
    );
    return () => cancelAnimation(opacity);
  }, [opacity, reducedMotion]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      style={[styles.caret, { width, height, backgroundColor: color }, style]}
      accessible={false}
    />
  );
}

const styles = StyleSheet.create({
  caret: {
    borderRadius: 1,
  },
});
