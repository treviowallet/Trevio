import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { colors, duration, easing, radius, scale } from '../tokens';

const HEIGHT = scale(3);

export type ProgressBarProps = {
  /** 0 … 1 */
  progress: number;
  accessibilityLabel?: string;
};

/**
 * Thin step-progress bar from the sign-up flow. Animates from the previous
 * step's value so moving forward feels continuous.
 */
export function ProgressBar({ progress, accessibilityLabel }: ProgressBarProps) {
  const clamped = Math.min(Math.max(progress, 0), 1);
  const value = useSharedValue(clamped);

  useEffect(() => {
    value.set(withTiming(clamped, { duration: duration.slow, easing: easing.out }));
  }, [clamped, value]);

  const fillStyle = useAnimatedStyle(() => ({ width: `${value.get() * 100}%` }));

  return (
    <View
      style={styles.track}
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
    >
      <Animated.View style={[styles.fill, fillStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: HEIGHT,
    alignSelf: 'stretch',
    backgroundColor: colors.progressTrack,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  fill: {
    height: HEIGHT,
    backgroundColor: colors.progressFill,
    borderRadius: radius.full,
  },
});
