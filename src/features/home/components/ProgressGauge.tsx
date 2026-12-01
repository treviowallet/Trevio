import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { colors, easing, fontFamily, scale, Text } from '@/design-system';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Open at the bottom: the arc runs 270°, from bottom-left round to bottom-right. */
const SWEEP = 270;
const START = 135; // degrees, clockwise from 3 o'clock
const FILL_MS = 700;

type Props = {
  value: number;
  total: number;
  size?: number;
  stroke?: number;
};

/**
 * "1/3"-style gauge: a light track with the done part in orange,
 * filling up from the bottom-left. The fill eases in when it appears.
 */
export function ProgressGauge({ value, total, size = scale(50), stroke = scale(6) }: Props) {
  const reducedMotion = useReducedMotion();
  const r = (size - stroke) / 2;
  const c = size / 2;
  const arcLength = (Math.PI * r * SWEEP) / 180;
  const target = total > 0 ? Math.min(value / total, 1) : 0;

  const shown = useSharedValue(reducedMotion ? target : 0);
  useEffect(() => {
    shown.set(
      reducedMotion
        ? target
        : withDelay(150, withTiming(target, { duration: FILL_MS, easing: easing.out })),
    );
  }, [shown, target, reducedMotion]);

  // The fill is the whole arc, revealed by sliding its dash along it.
  const fillProps = useAnimatedProps(() => ({
    strokeDashoffset: arcLength * (1 - shown.get()),
    // A round cap still draws a dot at zero length: hide it until there's progress.
    strokeOpacity: shown.get() > 0.001 ? 1 : 0,
  }));

  const arc = arcPath(c, c, r, START, START + SWEEP);

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Path
          d={arc}
          stroke={colors.setupProgressTrack}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
        />
        <AnimatedPath
          d={arc}
          stroke={colors.setupProgress}
          strokeLinecap="round"
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${arcLength} ${arcLength}`}
          animatedProps={fillProps}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text style={styles.count}>
          <Text style={styles.number}>{value}</Text>
          <Text style={styles.slash}>/</Text>
          <Text style={styles.number}>{total}</Text>
        </Text>
      </View>
    </View>
  );
}

/** SVG arc from `from`° to `to`° (clockwise, 0° = 3 o'clock). */
function arcPath(cx: number, cy: number, r: number, from: number, to: number) {
  const point = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return `${cx + r * Math.cos(rad)} ${cy + r * Math.sin(rad)}`;
  };
  const large = to - from > 180 ? 1 : 0;
  return `M ${point(from)} A ${r} ${r} 0 ${large} 1 ${point(to)}`;
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: {
    fontFamily: fontFamily.medium,
    fontSize: scale(12),
    lineHeight: scale(14),
  },
  number: {
    fontFamily: fontFamily.semibold,
    color: colors.textStrong,
  },
  slash: {
    color: colors.textFaint,
  },
});
