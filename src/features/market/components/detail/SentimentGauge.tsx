import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { colors, scale, Text } from '@/design-system';

export type Sentiment = 'bullish' | 'bearish' | 'neutral';

/** CoinGecko community votes → mood. Within 40–60% it's a toss-up. */
export function sentimentOf(upShare: number): Sentiment {
  if (upShare >= 60) return 'bullish';
  if (upShare <= 40) return 'bearish';
  return 'neutral';
}

export const SENTIMENT_COLOR = {
  bullish: colors.positive,
  bearish: colors.outgoing,
  neutral: colors.textInactive,
} as const;

type Props = { upShare: number; width: number };

const STROKE = scale(7);

/**
 * Half-dial from "Baixa" (left) to "Alta" (right). The track is gray; for a
 * clear mood the arc fills up to the knob in its color, as in the reference.
 */
export function SentimentGauge({ upShare, width }: Props) {
  const mood = sentimentOf(upShare);
  const color = SENTIMENT_COLOR[mood];
  const r = (width - STROKE) / 2;
  const cx = width / 2;
  const cy = r + STROKE / 2;
  const height = cy + STROKE / 2;

  const f = Math.min(Math.max(upShare / 100, 0), 1);
  const point = (t: number) => {
    const angle = Math.PI * (1 - t);
    return [cx + r * Math.cos(angle), cy - r * Math.sin(angle)] as const;
  };
  const [x0, y0] = point(0);
  const [x1, y1] = point(1);
  const [kx, ky] = point(f);

  return (
    <View style={{ width }}>
      <Svg width={width} height={height}>
        <Path
          d={`M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}`}
          stroke={colors.surfaceSelected}
          strokeWidth={STROKE}
          strokeLinecap="round"
          fill="none"
        />
        {mood !== 'neutral' && f > 0 && (
          <Path
            d={`M${x0},${y0} A${r},${r} 0 0 1 ${kx},${ky}`}
            stroke={color}
            strokeWidth={STROKE}
            strokeLinecap="round"
            fill="none"
          />
        )}
        <Circle cx={kx} cy={ky} r={STROKE * 0.8} fill={colors.background} stroke={color} strokeWidth={2} />
      </Svg>
      <View style={styles.ends}>
        <Text variant="micro" color={mood === 'bearish' ? 'outgoing' : 'textFaint'}>
          BAIXA
        </Text>
        <Text variant="micro" color={mood === 'bullish' ? 'positive' : 'textFaint'}>
          ALTA
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ends: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: scale(2),
  },
});
