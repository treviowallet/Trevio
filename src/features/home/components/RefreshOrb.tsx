import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { gradients, scale } from '@/design-system';

export const ORB_SIZE = scale(40);

/** Brand blue, light → deep (same family as the Uno mascot). */
const ORB_COLORS = gradients.brand;

type Props = {
  /** 0 … 1 — how far the user has pulled (1 = will refresh on release). */
  pull: SharedValue<number>;
  refreshing: boolean;
};

/**
 * Pull-to-refresh indicator: a soft gradient orb that grows as you pull and,
 * while refreshing, slowly drifts (rotating gradient + gentle breathing).
 * Ease-in-out timing only — no springs.
 */
export function RefreshOrb({ pull, refreshing }: Props) {
  const reducedMotion = useReducedMotion();
  const spin = useSharedValue(0);
  const breathe = useSharedValue(0);

  useEffect(() => {
    if (!refreshing || reducedMotion) {
      cancelAnimation(spin);
      cancelAnimation(breathe);
      breathe.set(withTiming(0, { duration: 200 }));
      return;
    }
    spin.set(0);
    spin.set(withRepeat(withTiming(360, { duration: 1800, easing: Easing.linear }), -1, false));
    breathe.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 700, easing: Easing.inOut(Easing.quad) }),
          withTiming(0, { duration: 700, easing: Easing.inOut(Easing.quad) }),
        ),
        -1,
        false,
      ),
    );
  }, [refreshing, reducedMotion, spin, breathe]);

  const style = useAnimatedStyle(() => {
    const p = pull.get();
    return {
      opacity: interpolate(p, [0, 0.35, 1], [0, 0.6, 1], 'clamp'),
      transform: [
        { translateY: interpolate(p, [0, 1], [-ORB_SIZE / 2, 0], 'clamp') },
        { scale: interpolate(p, [0, 1], [0.4, 1], 'clamp') * (1 + 0.08 * breathe.get()) },
        // While pulling, the gradient turns with the finger; then it drifts on its own.
        { rotate: `${p * 120 + spin.get()}deg` },
      ],
    };
  });

  return (
    <Animated.View style={[styles.orb, style]} pointerEvents="none">
      <LinearGradient
        colors={ORB_COLORS}
        start={{ x: 0.15, y: 0.1 }}
        end={{ x: 0.95, y: 0.9 }}
        style={StyleSheet.absoluteFill}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  orb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    overflow: 'hidden',
  },
});
