import { Image } from 'expo-image';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { colors, duration, easing, radius, RollingText, scale, spacing, Text } from '@/design-system';
import type { AccountCurrency } from '@/features/accounts/currencies';
import {
  currencySymbol,
  formatCurrency,
  formatPercentChange,
  HIDDEN_AMOUNT,
} from '@/lib/money/format';

type Props = {
  /** Balance of the selected currency account, in that currency. */
  balance: string | undefined;
  currency: AccountCurrency;
  change24h: number | undefined;
  hidden: boolean;
  /** Development-only shortcut (simulate money arriving). */
  onLongPress?: () => void;
};

/** "Saldo total" of the selected currency account and the 24h change pill. */
export function BalanceSummary({ balance, currency, change24h, hidden, onLongPress }: Props) {
  const amount =
    balance === undefined
      ? ''
      : hidden
        ? `${currencySymbol(currency)} ${HIDDEN_AMOUNT}`
        : formatCurrency(balance, currency);

  return (
    <View style={styles.summary}>
      <Text variant="label" color="textMuted">
        Saldo total
      </Text>

      <View style={styles.amountBlock}>
        <View style={styles.amountRow}>
          {balance === undefined ? (
            <View style={styles.amountPlaceholder} />
          ) : (
            <Pressable
              onLongPress={onLongPress}
              disabled={!onLongPress}
              delayLongPress={600}
              accessible={false}
            >
              {hidden ? (
                <Animated.View
                  key={amount}
                  entering={FadeIn.duration(duration.base).easing(easing.out)}
                >
                  <Text variant="balance" color="textBalance" accessibilityLabel="Saldo oculto">
                    {amount}
                  </Text>
                </Animated.View>
              ) : (
                // Re-keyed per currency: switching accounts fades, money arriving rolls.
                <Animated.View
                  key={currency}
                  entering={FadeIn.duration(duration.base).easing(easing.out)}
                >
                  <RollingText
                    value={amount}
                    variant="balance"
                    color="textBalance"
                    accessibilityLabel={`Saldo total ${amount}`}
                  />
                </Animated.View>
              )}
            </Pressable>
          )}
        </View>

        {change24h !== undefined && (
          <View style={styles.changePill} accessibilityLabel={`Variação de ${formatPercentChange(change24h)}`}>
            <View style={styles.changeBadge}>
              <Image
                source={require('@/assets/icons/home/arrow-up-small.svg')}
                style={[styles.changeIcon, change24h < 0 && styles.changeIconDown]}
              />
            </View>
            <Text variant="caption" color="positive">
              {formatPercentChange(change24h)}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  amountBlock: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  amountRow: {
    minHeight: scale(43.2),
    justifyContent: 'center',
  },
  amountPlaceholder: {
    width: scale(150),
    height: scale(32),
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  changePill: {
    height: scale(28),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingLeft: spacing.xxs,
    paddingRight: spacing.xs,
    backgroundColor: colors.positiveSurface,
    borderRadius: radius.full,
  },
  changeBadge: {
    width: scale(20),
    height: scale(20),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.positiveBadge,
    borderRadius: radius.full,
  },
  changeIcon: {
    width: scale(12),
    height: scale(12),
  },
  changeIconDown: {
    transform: [{ rotate: '180deg' }],
  },
});
