import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, duration, easing, radius, scale, screenGutter, spacing, typography } from '../tokens';
import { PressableScale } from './PressableScale';

export type FilterChipOption<T extends string> = { value: T; label: string };

export type FilterChipsProps<T extends string> = {
  options: readonly FilterChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
};

/**
 * Horizontal row of single-select filter pills. Bleeds to the screen edges
 * (so it can scroll past the gutter) and eases between states — no springs.
 */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: FilterChipsProps<T>) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={styles.row}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((option) => (
        <Chip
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
    </ScrollView>
  );
}

type ChipProps = { label: string; selected: boolean; onPress: () => void };

function Chip({ label, selected, onPress }: ChipProps) {
  const progress = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    progress.set(withTiming(selected ? 1 : 0, { duration: duration.base, easing: easing.out }));
  }, [selected, progress]);

  const chipStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.get(), [0, 1], [colors.surfaceMuted, colors.primary]),
  }));
  const labelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [colors.textPrimary, colors.onPrimary]),
  }));

  return (
    <PressableScale
      haptic={false}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
    >
      <Animated.View style={[styles.chip, chipStyle]}>
        <Animated.Text style={[styles.label, labelStyle]} maxFontSizeMultiplier={1.4} numberOfLines={1}>
          {label}
        </Animated.Text>
      </Animated.View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  scroller: {
    marginHorizontal: -screenGutter,
    flexGrow: 0,
  },
  row: {
    gap: spacing.xs,
    paddingHorizontal: screenGutter,
  },
  chip: {
    height: scale(36),
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderCurve: 'continuous',
  },
  label: {
    ...typography.label,
  },
});
