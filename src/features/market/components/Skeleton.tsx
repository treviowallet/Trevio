import { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors, easing, radius, scale, spacing } from '@/design-system';

import { COIN_ROW_HEIGHT } from './CoinRow';

/** Calm opacity breathing (timing, no spring) shared by every placeholder. */
function usePulse() {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reducedMotion) return;
    opacity.set(withRepeat(withTiming(0.45, { duration: 900, easing: easing.inOut }), -1, true));
    return () => cancelAnimation(opacity);
  }, [opacity, reducedMotion]);

  return useAnimatedStyle(() => ({ opacity: opacity.get() }));
}

type BlockProps = { width: DimensionValue; height: number; round?: boolean };

export function SkeletonBlock({ width, height, round }: BlockProps) {
  const pulse = usePulse();
  return (
    <Animated.View
      style={[
        styles.block,
        { width, height, borderRadius: round ? height / 2 : scale(6) },
        pulse,
      ]}
    />
  );
}

/** Placeholder with the exact geometry of a CoinRow. */
export function CoinRowSkeleton() {
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.left}>
        <SkeletonBlock width={scale(40)} height={scale(40)} round />
        <View style={styles.texts}>
          <SkeletonBlock width={scale(84)} height={scale(12)} />
          <SkeletonBlock width={scale(56)} height={scale(10)} />
        </View>
      </View>
      <View style={styles.right}>
        <SkeletonBlock width={scale(72)} height={scale(12)} />
        <SkeletonBlock width={scale(40)} height={scale(10)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    backgroundColor: colors.surfaceSelected,
  },
  row: {
    height: COIN_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  texts: {
    gap: spacing.xs,
  },
  right: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
});
