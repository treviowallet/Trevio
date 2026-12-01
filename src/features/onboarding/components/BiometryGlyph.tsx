import { useEffect } from 'react';
import Animated, {
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { colors, easing } from '@/design-system';
import type { BiometryKind } from '@/lib/biometrics';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Generous upper bound of each path's length, so the dash covers it fully. */
const DASH = 60;

/** Original line glyphs in a 32×32 box (not Apple's artwork). */
const PATHS: Record<BiometryKind, string[]> = {
  face: [
    // Corner brackets
    'M4 10 V7 A3 3 0 0 1 7 4 H10',
    'M22 4 H25 A3 3 0 0 1 28 7 V10',
    'M28 22 V25 A3 3 0 0 1 25 28 H22',
    'M10 28 H7 A3 3 0 0 1 4 25 V22',
    // Eyes, nose, smile
    'M11.5 12 V14',
    'M20.5 12 V14',
    'M16 12 V17.5 H14.8',
    'M11.5 21 Q16 24.5 20.5 21',
  ],
  fingerprint: [
    'M9 12.5 A8 8 0 0 1 23 12.5',
    'M7.5 18 A9 9 0 0 1 7.6 15.5',
    'M24.4 15.5 A9 9 0 0 1 24 22',
    'M11.5 24 A6.5 6.5 0 0 1 9.5 17 A6.5 6.5 0 0 1 22.5 17 V19',
    'M16 17 V20 A5 5 0 0 0 18.5 25',
    'M13 20.5 A3 3 0 0 1 13 17.5 A3 3 0 0 1 19 17',
  ],
};

type Props = { kind: BiometryKind; size: number };

/** Biometry icon that draws itself in (ease-out), like the success check. */
export function BiometryGlyph({ kind, size }: Props) {
  const reducedMotion = useReducedMotion();
  const draw = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) return;
    draw.set(withDelay(200, withTiming(1, { duration: 700, easing: easing.out })));
  }, [draw, reducedMotion]);

  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: DASH * (1 - draw.get()),
  }));

  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" fill="none">
      {PATHS[kind].map((d) => (
        <AnimatedPath
          key={d}
          d={d}
          stroke={colors.primary}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={DASH}
          animatedProps={animatedProps}
        />
      ))}
    </Svg>
  );
}
