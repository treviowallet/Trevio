import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, PressableScale, radius, scale, spacing, Text } from '@/design-system';

import type { MarketCoin } from '../api/market';
import { formatCompactUsd, formatPrice } from '../format';
import { ChangeIndicator } from './ChangeIndicator';
import { CoinAvatar } from './CoinAvatar';

type Props = {
  coin: MarketCoin;
  onPress: (coin: MarketCoin) => void;
};

const ICON = scale(40);

/**
 * Figma Mercado row (same card as "Transaction"): logo, name + ticker, price
 * + 24h change. The ticker line also carries the market cap.
 */
export const CoinRow = memo(function CoinRow({ coin, onPress }: Props) {
  const price = formatPrice(coin.price);
  const marketCap = coin.marketCap !== null ? formatCompactUsd(coin.marketCap) : null;

  return (
    <PressableScale
      haptic={false}
      pressedScale={0.98}
      onPress={() => onPress(coin)}
      accessibilityLabel={`${coin.name}, ${price}${marketCap ? `, capitalização ${marketCap}` : ''}`}
      accessibilityHint="Abre os detalhes da criptomoeda"
      style={styles.row}
    >
      <View style={styles.left}>
        <CoinAvatar uri={coin.image} symbol={coin.symbol} size={ICON} />
        <View style={styles.texts}>
          <Text variant="label" color="textStrong" numberOfLines={1}>
            {coin.name}
          </Text>
          <Text variant="caption" color="textRowSecondary" numberOfLines={1}>
            {marketCap ? `${coin.symbol} · ${marketCap}` : coin.symbol}
          </Text>
        </View>
      </View>

      <View style={styles.right}>
        <Text variant="label" color="textStrong">
          {price}
        </Text>
        <ChangeIndicator value={coin.change24h} />
      </View>
    </PressableScale>
  );
});

export const COIN_ROW_HEIGHT = scale(60);

const styles = StyleSheet.create({
  row: {
    height: COIN_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  texts: {
    gap: spacing.xxs,
    flexShrink: 1,
  },
  right: {
    alignItems: 'flex-end',
    gap: spacing.xxs,
  },
});
