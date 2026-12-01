import { type ReactNode, useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, duration, easing, radius, scale, spacing, typography } from '../tokens';
import { PressableScale, type PressableScaleProps } from './PressableScale';

export type PillButtonProps = Omit<PressableScaleProps, 'children'> & {
  label: string;
  icon?: ReactNode;
  /**
   * Brief confirmation (e.g. right after "Copiar"): the pill eases to green
   * and shows `successLabel`, then eases back when this turns false.
   */
  success?: boolean;
  successLabel?: string;
  /** Fill at rest (default: muted gray; white on gray backgrounds). */
  restColor?: string;
};

/** Rounded secondary action with an icon ("Copiar", "Visualizar"). */
export function PillButton({
  label,
  icon,
  success = false,
  successLabel,
  restColor = colors.surfaceMuted,
  style,
  ...rest
}: PillButtonProps) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(success ? 1 : 0);
  useEffect(() => {
    const to = success ? 1 : 0;
    progress.set(reducedMotion ? to : withTiming(to, { duration: duration.base, easing: easing.out }));
  }, [success, progress, reducedMotion]);

  const surfaceStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.get(),
      [0, 1],
      [restColor, colors.successSurface],
    ),
  }));
  const labelStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.get(), [0, 1], [colors.textAction, colors.success]),
  }));

  const shown = success && successLabel ? successLabel : label;

  return (
    <PressableScale accessibilityLabel={label} style={[styles.base, style]} {...rest}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.surface, surfaceStyle]} />
      {icon}
      <Animated.Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        maxFontSizeMultiplier={1.4}
        accessibilityLiveRegion="polite"
        style={[typography.label, styles.label, labelStyle]}
      >
        {shown}
      </Animated.Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    flex: 1,
    height: scale(44),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  surface: {
    borderRadius: radius.full,
  },
  label: {
    flexShrink: 1,
  },
});
