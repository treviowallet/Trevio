import * as Haptics from 'expo-haptics';
import { useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { colors, radius, scale, spacing, Text } from '@/design-system';

import type { PricePoint } from '../api/market';
import { formatPrice } from '../format';

type Props = {
  points: PricePoint[];
  color: string;
  height: number;
  /** Called with the point under the finger, or null when released. */
  onScrub: (point: PricePoint | null) => void;
};

/** Enough detail for a phone-width line; keeps paths and scrubbing cheap. */
const MAX_POINTS = 160;
/** Room above/below the line for the high/low price pills. */
const LABEL_H = scale(20);
const PAD_Y = LABEL_H + spacing.xs;
const DOT = 5;

function downsample(points: PricePoint[]): PricePoint[] {
  if (points.length <= MAX_POINTS) return points;
  const step = (points.length - 1) / (MAX_POINTS - 1);
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]!);
}

/**
 * Reference chart: a clean price line with the period's high and low marked
 * by small gray pills right above/below their points. Press and drag to read
 * the price at any moment (the pills step aside while scrubbing).
 */
export function PriceChart({ points, color, height, onScrub }: Props) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const lastIndex = useRef<number | null>(null);

  const data = useMemo(() => downsample(points), [points]);

  const geometry = useMemo(() => {
    if (width === 0 || data.length < 2) return null;
    let hi = 0;
    let lo = 0;
    data.forEach((p, i) => {
      if (p[1] > data[hi]![1]) hi = i;
      if (p[1] < data[lo]![1]) lo = i;
    });
    const max = data[hi]![1];
    const min = data[lo]![1];
    const span = max - min || 1;
    const x = (i: number) => (i / (data.length - 1)) * width;
    const y = (price: number) => PAD_Y + (1 - (price - min) / span) * (height - PAD_Y * 2);
    const coords = data.map((p, i) => [x(i), y(p[1])] as const);
    const line = coords
      .map(([cx, cy], i) => `${i === 0 ? 'M' : 'L'}${cx.toFixed(2)},${cy.toFixed(2)}`)
      .join('');
    return { coords, line, hi: { x: x(hi), y: y(max), price: max }, lo: { x: x(lo), y: y(min), price: min } };
  }, [data, width, height]);

  const indexAt = (e: GestureResponderEvent) => {
    const ratio = Math.min(Math.max(e.nativeEvent.locationX / (width || 1), 0), 1);
    return Math.round(ratio * (data.length - 1));
  };

  const scrubTo = (e: GestureResponderEvent) => {
    const i = indexAt(e);
    if (i === lastIndex.current) return;
    lastIndex.current = i;
    setActive(i);
    onScrub(data[i] ?? null);
  };

  const release = () => {
    lastIndex.current = null;
    setActive(null);
    onScrub(null);
  };

  const cursor = active !== null && geometry ? geometry.coords[active] : null;

  return (
    <View
      style={{ height }}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !!geometry}
      onMoveShouldSetResponder={() => !!geometry}
      // Keep the gesture while dragging sideways, even inside a ScrollView.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        void Haptics.selectionAsync();
        scrubTo(e);
      }}
      onResponderMove={scrubTo}
      onResponderRelease={release}
      onResponderTerminate={release}
      accessibilityLabel="Gráfico de preço. Toque e arraste para ver o preço em cada momento."
    >
      {geometry && (
        <>
          <Svg width={width} height={height}>
            <Path
              d={geometry.line}
              fill="none"
              stroke={color}
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {cursor && (
              <>
                <Line
                  x1={cursor[0]}
                  x2={cursor[0]}
                  y1={0}
                  y2={height}
                  stroke={colors.textInactive}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
                <Circle
                  cx={cursor[0]}
                  cy={cursor[1]}
                  r={DOT}
                  fill={color}
                  stroke={colors.background}
                  strokeWidth={2}
                />
              </>
            )}
          </Svg>
          {!cursor && (
            <>
              <ExtremeLabel x={geometry.hi.x} top={geometry.hi.y - LABEL_H - scale(4)} width={width} price={geometry.hi.price} />
              <ExtremeLabel x={geometry.lo.x} top={geometry.lo.y + scale(4)} width={width} price={geometry.lo.price} />
            </>
          )}
        </>
      )}
    </View>
  );
}

type LabelProps = { x: number; top: number; width: number; price: number };

/** Gray pill centered on its point, kept inside the chart's edges. */
function ExtremeLabel({ x, top, width, price }: LabelProps) {
  const [labelWidth, setLabelWidth] = useState(0);
  const left = Math.min(Math.max(x - labelWidth / 2, 0), Math.max(width - labelWidth, 0));

  return (
    <View
      pointerEvents="none"
      onLayout={(e) => setLabelWidth(e.nativeEvent.layout.width)}
      style={[styles.label, { top, left, opacity: labelWidth ? 1 : 0 }]}
    >
      <Text variant="micro" color="textRowSecondary">
        {formatPrice(price, true)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    position: 'absolute',
    height: LABEL_H,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
  },
});
