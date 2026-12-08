import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, duration, easing, PressableScale, radius, scale, spacing, typography } from '@/design-system';

import type { ChartPeriod } from '../api/market';

export const PERIOD_OPTIONS: readonly { value: ChartPeriod; label: string }[] = [
  { value: '1', label: '1D' },
  { value: '7', label: '1S' },
  { value: '30', label: '1M' },
  { value: '90', label: '3M' },
  { value: '365', label: '1A' },
  { value: 'max', label: 'Máx' },
];

type Props = { value: ChartPeriod; onChange: (value: ChartPeriod) => void };

/**
 * Reference period row under the chart: small pills spread across the full
 * width; the selected one fills with the brand blue (eased, no spring).
 */
export function PeriodSelector({ value, onChange }: Props) {
  return (
    <View style={styles.row} accessibilityRole="tablist" accessibilityLabel="Período do gráfico">
      {PERIOD_OPTIONS.map((option) => (
        <Pill
          key={option.value}
          label={option.label}
          selected={option.value === value}
          onPress={() => {
            if (option.value === value) return;
            void Haptics.selectionAsync();
            onChange(option.value);
          }}
        />
      ))}
    </View>
  );
}

function Pill({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const progress = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    progress.set(withTiming(selected ? 1 : 0, { duration: duration.base, easing: easing.out }));
  }, [selected, progress]);

  const pillStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.get(), [0, 1], ['rgba(31,117,215,0)', colors.primary]),
  }));
  const textStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [colors.textRowSecondary, colors.onPrimary]),
  }));

  return (
    <PressableScale
      haptic={false}
      pressedScale={0.94}
      onPress={onPress}
      hitSlop={spacing.xs}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
    >
      <Animated.View style={[styles.pill, pillStyle]}>
        <Animated.Text style={[styles.label, textStyle]} maxFontSizeMultiplier={1.3}>
          {label}
        </Animated.Text>
      </Animated.View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pill: {
    height: scale(28),
    minWidth: scale(40),
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.full,
    borderCurve: 'continuous',
  },
  label: {
    ...typography.caption,
  },
});
