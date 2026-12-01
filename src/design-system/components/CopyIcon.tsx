import { Image, type ImageSource } from 'expo-image';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { duration, easing } from '../tokens';

export type CopyIconProps = {
  copied: boolean;
  size: number;
  /** The copy glyph in its normal color. */
  source: ImageSource | number;
};

/**
 * Copy glyph that turns into a green check after copying: the copy icon fades
 * and shrinks away while the check fades in growing to full size — calm, no
 * bounce — and the reverse when it goes back.
 */
export function CopyIcon({ copied, size, source }: CopyIconProps) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(copied ? 1 : 0);
  useEffect(() => {
    const to = copied ? 1 : 0;
    progress.set(reducedMotion ? to : withTiming(to, { duration: duration.base, easing: easing.out }));
  }, [copied, progress, reducedMotion]);

  const copyStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: interpolate(p, [0, 0.6], [1, 0], 'clamp'),
      transform: [{ scale: interpolate(p, [0, 1], [1, 0.5]) }],
    };
  });
  const checkStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: interpolate(p, [0.3, 1], [0, 1], 'clamp'),
      transform: [{ scale: interpolate(p, [0, 1], [0.5, 1]) }],
    };
  });

  const box = { width: size, height: size };
  return (
    <View style={box}>
      <Animated.View style={[StyleSheet.absoluteFill, copyStyle]}>
        <Image source={source} style={box} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, checkStyle]}>
        <Image source={require('@/assets/icons/check-success.svg')} style={box} />
      </Animated.View>
    </View>
  );
}
