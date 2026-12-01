import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

import { colors, radius, scale, spacing } from '../tokens';

const DOT = scale(4);
const ACTIVE_WIDTH = scale(20);

export type PageIndicatorProps = {
  count: number;
  /** Continuous page position (0 … count-1), typically scrollX / pageWidth. */
  progress: SharedValue<number>;
};

/** Pill-style pager indicator that morphs continuously with the scroll position. */
export function PageIndicator({ count, progress }: PageIndicatorProps) {
  return (
    <View style={styles.row} accessibilityRole="progressbar">
      {Array.from({ length: count }, (_, i) => (
        <Dot key={i} index={i} progress={progress} />
      ))}
    </View>
  );
}

function Dot({ index, progress }: { index: number; progress: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const range = [index - 1, index, index + 1];
    return {
      width: interpolate(progress.get(), range, [DOT, ACTIVE_WIDTH, DOT], 'clamp'),
      backgroundColor: interpolateColor(progress.get(), range, [
        colors.indicatorInactive,
        colors.indicatorActive,
        colors.indicatorInactive,
      ]),
    };
  });

  return <Animated.View style={[styles.dot, style]} />;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  dot: {
    height: DOT,
    borderRadius: radius.full,
  },
});
