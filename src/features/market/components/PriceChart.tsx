import * as Haptics from 'expo-haptics';
import { useMemo, useRef, useState } from 'react';
import {
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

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
const DOT = 5;
/** Keeps the line (and the scrub dot) off the top and bottom edges. */
const PAD_Y = DOT + 3;

function downsample(points: PricePoint[]): PricePoint[] {
  if (points.length <= MAX_POINTS) return points;
  const step = (points.length - 1) / (MAX_POINTS - 1);
  return Array.from({ length: MAX_POINTS }, (_, i) => points[Math.round(i * step)]!);
}

/**
 * Figma chart: a clean price line filling the card, nothing else. Press and
 * drag to read the price at any moment.
 */
export function PriceChart({ points, color, height, onScrub }: Props) {
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const lastIndex = useRef<number | null>(null);

  const data = useMemo(() => downsample(points), [points]);

  const geometry = useMemo(() => {
    if (width === 0 || data.length < 2) return null;
    const prices = data.map((p) => p[1]);
    const max = Math.max(...prices);
    const min = Math.min(...prices);
    const span = max - min || 1;
    const x = (i: number) => (i / (data.length - 1)) * width;
    const y = (price: number) => PAD_Y + (1 - (price - min) / span) * (height - PAD_Y * 2);
    const coords = data.map((p, i) => [x(i), y(p[1])] as const);
    const line = coords
      .map(([cx, cy], i) => `${i === 0 ? 'M' : 'L'}${cx.toFixed(2)},${cy.toFixed(2)}`)
      .join('');
    return { coords, line };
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
      )}
    </View>
  );
}

