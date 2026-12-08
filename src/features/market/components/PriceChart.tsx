import * as Haptics from 'expo-haptics';
import { useMemo, useRef, useState } from 'react';
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { colors } from '@/design-system';

import type { PricePoint } from '../api/market';

type Props = {
  points: PricePoint[];
  color: string;
  height: number;
  /** Called with the point under the finger, or null when released. */
  onScrub: (point: PricePoint | null) => void;
};

/** Enough detail for a phone-width line; keeps paths and scrubbing cheap. */
const MAX_POINTS = 160;
/** Room above/below the line so the cursor dot never clips. */
const PAD_Y = 8;
const DOT = 5;

function downsample(points: PricePoint[]): PricePoint[] {
  if (points.length <= MAX_POINTS) return points;
  const step = (points.length - 1) / (MAX_POINTS - 1);
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]!);
}

/**
 * Price line with a soft fill and a dotted line at the period's opening
 * price. Press and drag to read the price at any moment.
 */
export function PriceChart({ points, color, height, onScrub }: Props) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const lastIndex = useRef<number | null>(null);

  const data = useMemo(() => downsample(points), [points]);

  const geometry = useMemo(() => {
    if (width === 0 || data.length < 2) return null;
    const prices = data.map((p) => p[1]);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const span = max - min || 1;
    const x = (i: number) => (i / (data.length - 1)) * width;
    const y = (price: number) => PAD_Y + (1 - (price - min) / span) * (height - PAD_Y * 2);
    const coords = data.map((p, i) => [x(i), y(p[1])] as const);
    const line = coords.map(([cx, cy], i) => `${i === 0 ? 'M' : 'L'}${cx.toFixed(2)},${cy.toFixed(2)}`).join('');
    const area = `${line}L${width},${height}L0,${height}Z`;
    return { coords, line, area, baseline: y(data[0]![1]) };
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
        <Svg width={width} height={height}>
          <Defs>
            <LinearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0.16} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Line
            x1={0}
            x2={width}
            y1={geometry.baseline}
            y2={geometry.baseline}
            stroke={colors.indicatorInactive}
            strokeWidth={1}
            strokeDasharray="2 4"
          />
          <Path d={geometry.area} fill="url(#priceFill)" />
          <Path
            d={geometry.line}
            fill="none"
            stroke={color}
            strokeWidth={2}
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
              />
              <Circle cx={cursor[0]} cy={cursor[1]} r={DOT} fill={color} stroke={colors.background} strokeWidth={2} />
            </>
          )}
        </Svg>
      )}
    </View>
  );
}
