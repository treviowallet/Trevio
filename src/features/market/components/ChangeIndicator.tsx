import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { scale, Text, type ColorToken, type TypographyVariant } from '@/design-system';

import { formatChange, trendOf } from '../format';

type Props = {
  value: number | null;
  variant?: TypographyVariant;
  /** Text after the percentage, e.g. "em 24h" (stays gray). */
  suffix?: string;
  /** Shown instead of the percentage (e.g. "US$ 0,32"); `value` still sets the direction. */
  label?: string;
  /** Drop the +/- sign: the triangle already shows the direction. */
  unsigned?: boolean;
};

const TREND_COLOR: Record<'up' | 'down' | 'flat', ColorToken> = {
  up: 'positive',
  down: 'outgoing',
  flat: 'textRowSecondary',
};

/** Figma: 10pt box; the rounded triangle sits 15% from the top, 17.66% from the sides. */
const BOX = scale(10);

/** Figma price change: small rounded triangle + "+3,2%" in green, "-0,8%" in red. */
export function ChangeIndicator({ value, variant = 'caption', suffix, label: custom, unsigned }: Props) {
  const trend = trendOf(value);
  const label = custom ?? formatChange(value, unsigned);
  const spoken = trend === 'up' ? `alta de ${label}` : trend === 'down' ? `queda de ${label}` : label;

  return (
    <View style={styles.row} accessible accessibilityLabel={suffix ? `${spoken} ${suffix}` : spoken}>
      {trend !== 'flat' && (
        <View style={styles.box}>
          <Image
            source={
              trend === 'up'
                ? require('@/assets/icons/market/change-up.svg')
                : require('@/assets/icons/market/change-down.svg')
            }
            style={[styles.glyph, trend === 'down' && styles.flipped]}
          />
        </View>
      )}
      <Text variant={variant} color={TREND_COLOR[trend]}>
        {label}
      </Text>
      {suffix && (
        <Text variant={variant} color="textRowSecondary">
          {` ${suffix}`}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  box: {
    width: BOX,
    height: BOX,
  },
  glyph: {
    position: 'absolute',
    top: '15%',
    bottom: '25%',
    left: '17.66%',
    right: '17.66%',
  },
  // Figma flips the same triangle vertically for a fall.
  flipped: {
    top: '25%',
    bottom: '15%',
    transform: [{ scaleY: -1 }],
  },
});
