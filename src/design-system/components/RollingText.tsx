import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { easing, type ColorToken, type TypographyVariant, typography } from '../tokens';
import { Text } from './Text';

export type RollingTextProps = {
  value: string;
  variant: TypographyVariant;
  color?: ColorToken;
  /** Delay between characters, right to left (ms). */
  stagger?: number;
  duration?: number;
  accessibilityLabel?: string;
};

/**
 * Text whose changed characters roll like a counter: the old glyph drops out
 * below while the new one comes down from above, right-most first. Characters
 * are keyed from the right so "9.867,00" → "10.084,00" lines up correctly.
 * Unchanged characters stay still, and so does a leading currency symbol.
 * First render doesn't animate; digits added later roll in.
 */
export function RollingText({
  value,
  variant,
  color = 'textPrimary',
  stagger = 45,
  duration = 520,
  accessibilityLabel,
}: RollingTextProps) {
  // A leading symbol ("US$ ", "€ ") stays still; only the number rolls.
  const split = value.search(/[\d-]/);
  const prefix = split > 0 ? value.slice(0, split) : '';
  const chars = (split > 0 ? value.slice(split) : value).split('');
  const lineHeight = typography[variant].lineHeight ?? typography[variant].fontSize * 1.2;
  // Characters present on the first render appear still; later ones roll in.
  const [initialLength] = useState(chars.length);

  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? value}
    >
      {prefix !== '' && (
        <Text variant={variant} color={color}>
          {prefix}
        </Text>
      )}
      {chars.map((char, i) => {
        const fromRight = chars.length - 1 - i;
        return (
          <RollingChar
            key={fromRight}
            char={char}
            animateOnMount={fromRight >= initialLength}
            delay={fromRight * stagger}
            duration={duration}
            lineHeight={lineHeight}
            variant={variant}
            color={color}
          />
        );
      })}
    </View>
  );
}

type CharProps = {
  char: string;
  /** Rolls in from above when it first appears (the number grew a digit). */
  animateOnMount: boolean;
  delay: number;
  duration: number;
  lineHeight: number;
  variant: TypographyVariant;
  color: ColorToken;
};

function RollingChar({
  char,
  animateOnMount,
  delay,
  duration,
  lineHeight,
  variant,
  color,
}: CharProps) {
  const reducedMotion = useReducedMotion();
  const [current, setCurrent] = useState(char);
  // '' = nothing before (roll in from above); null = no animation pending.
  const [previous, setPrevious] = useState<string | null>(animateOnMount ? '' : null);
  if (char !== current) {
    setPrevious(current);
    setCurrent(char);
  }

  const progress = useSharedValue(1);
  useEffect(() => {
    if (previous === null) return;
    if (reducedMotion) {
      progress.set(1);
      return;
    }
    progress.set(0);
    progress.set(withDelay(delay, withTiming(1, { duration, easing: easing.out })));
  }, [current, previous, delay, duration, progress, reducedMotion]);

  const incomingStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: interpolate(p, [0, 0.5], [0, 1], 'clamp'),
      transform: [{ translateY: interpolate(p, [0, 1], [-lineHeight * 0.9, 0]) }],
    };
  });
  const outgoingStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: interpolate(p, [0, 0.5], [1, 0], 'clamp'),
      transform: [{ translateY: interpolate(p, [0, 1], [0, lineHeight * 0.9]) }],
    };
  });

  return (
    <View style={[styles.cell, { height: lineHeight }]}>
      <Animated.View style={incomingStyle}>
        <Text variant={variant} color={color} style={styles.glyph}>
          {current}
        </Text>
      </Animated.View>
      {previous !== null && (
        <Animated.View style={[StyleSheet.absoluteFill, outgoingStyle]}>
          <Text variant={variant} color={color} style={styles.glyph}>
            {previous}
          </Text>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
  },
  cell: {
    overflow: 'hidden',
  },
  glyph: {
    // Equal-width digits keep the number from jittering while it rolls.
    fontVariant: ['tabular-nums'],
  },
});
