import { ScrollView, StyleSheet, View } from 'react-native';

import { colors, PressableScale, radius, scale, screenGutter, spacing, Text } from '@/design-system';

import type { TrendingCoin } from '../api/market';
import { ChangeIndicator } from './ChangeIndicator';
import { CoinAvatar } from './CoinAvatar';
import { SkeletonBlock } from './Skeleton';

type Props = {
  coins: TrendingCoin[] | undefined;
  onPress: (coin: TrendingCoin) => void;
};

const AVATAR = scale(20);

/**
 * "Em alta": the coins most searched on CoinGecko today, as pills that
 * scroll past the gutter like the filter chips. Hidden if trending fails —
 * it's a nice-to-have, not core data.
 */
export function TrendingStrip({ coins, onPress }: Props) {
  if (coins && coins.length === 0) return null;

  return (
    <View style={styles.section}>
      <Text variant="sectionTitle" accessibilityRole="header">
        Em alta
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scroller}
        contentContainerStyle={styles.row}
      >
        {coins
          ? coins.slice(0, 10).map((coin) => (
              <PressableScale
                key={coin.id}
                haptic={false}
                pressedScale={0.96}
                onPress={() => onPress(coin)}
                accessibilityLabel={`${coin.name}, em alta`}
                style={styles.pill}
              >
                <CoinAvatar id={coin.id} uri={coin.image} symbol={coin.symbol} size={AVATAR} />
                <Text variant="label" color="textStrong">
                  {coin.symbol}
                </Text>
                <ChangeIndicator value={coin.change24h} />
              </PressableScale>
            ))
          : [0, 1, 2, 3].map((i) => <SkeletonBlock key={i} width={scale(104)} height={scale(36)} round />)}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
  },
  scroller: {
    marginHorizontal: -screenGutter,
    flexGrow: 0,
  },
  row: {
    gap: spacing.xs,
    paddingHorizontal: screenGutter,
  },
  pill: {
    height: scale(36),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingLeft: spacing.xs,
    paddingRight: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.full,
    borderCurve: 'continuous',
  },
});
