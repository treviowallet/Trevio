import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { colors, duration, easing, scale } from '../tokens';

export type PinDotsProps = {
  length?: number;
  filled: number;
  /** Increment to trigger the error shake + red flash. */
  errorKey?: number;
};

const DOT = scale(8);

/** PIN progress dots: each fills with a soft grow; errors shake and flash red. */
export function PinDots({ length = 4, filled, errorKey = 0 }: PinDotsProps) {
  const reducedMotion = useReducedMotion();
  const shakeX = useSharedValue(0);
  const errorP = useSharedValue(0);

  useEffect(() => {
    if (errorKey === 0) return;
    const t = { duration: reducedMotion ? 0 : 70, easing: easing.inOut };
    shakeX.set(
      withSequence(withTiming(-6, t), withTiming(6, t), withTiming(-4, t), withTiming(4, t), withTiming(0, t)),
    );
    errorP.set(
      withSequence(
        withTiming(1, { duration: reducedMotion ? 0 : duration.fast }),
        withTiming(0, { duration: reducedMotion ? 0 : 600 }),
      ),
    );
  }, [errorKey, errorP, shakeX, reducedMotion]);

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.get() }] }));

  return (
    <Animated.View
      style={[styles.row, rowStyle]}
      accessible
      accessibilityLabel={`${filled} de ${length} dígitos inseridos`}
    >
      {Array.from({ length }, (_, i) => (
        <Dot key={i} active={i < filled} errorP={errorP} reducedMotion={reducedMotion} />
      ))}
    </Animated.View>
  );
}

function Dot({
  active,
  errorP,
  reducedMotion,
}: {
  active: boolean;
  errorP: SharedValue<number>;
  reducedMotion: boolean;
}) {
  const fill = useSharedValue(active ? 1 : 0);

  useEffect(() => {
    fill.set(withTiming(active ? 1 : 0, { duration: reducedMotion ? 0 : duration.base, easing: easing.out }));
  }, [active, fill, reducedMotion]);

  const style = useAnimatedStyle(() => {
    const f = fill.get();
    const base = interpolateColor(f, [0, 1], [colors.pinDotEmpty, colors.indicatorActive]);
    return {
      backgroundColor: interpolateColor(errorP.get(), [0, 1], [base, colors.danger]),
      // Grows slightly as it fills, settling at full size (no overshoot).
      transform: [{ scale: 0.75 + 0.25 * f }],
    };
  });

  return <Animated.View style={[styles.dot, style]} />;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scale(48),
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
  },
});