import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { colors } from '@/design-system';
import { getDepositAsset } from '@/features/deposit/assets';
import type { Transaction } from '@/features/wallet/api';

type Props = {
  transaction: Transaction;
  /** Circle diameter. */
  size: number;
  /** Glyph size inside the circle. */
  iconSize: number;
};

/**
 * Round badge for a transaction, shared by the list rows and the details sheet:
 * - pending → timer (amber)
 * - deposit (money added to Trevio) → Phosphor "Plus" (green)
 * - stablecoin received from an external wallet → the token's icon (USDT uses
 *   the US flag, as everywhere in Trevio) with a small ↘ badge
 * - other incoming → ↘ arrow (green) · outgoing → ↗ arrow (red)
 */
export function TransactionIcon({ transaction: tx, size, iconSize }: Props) {
  const pending = tx.status === 'pending';
  const incoming = tx.direction === 'in';

  if (!pending && incoming && tx.crypto) {
    const badge = Math.round(size * 0.42);
    return (
      <View style={{ width: size, height: size }}>
        <Image
          source={getDepositAsset(tx.token).flag}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          accessibilityIgnoresInvertColors
        />
        <View
          style={[
            styles.badge,
            styles.cornerBadge,
            { width: badge, height: badge, borderRadius: badge / 2 },
          ]}
        >
          <Image
            source={require('@/assets/icons/home/arrow-in.svg')}
            style={{ width: badge * 0.7, height: badge * 0.7, transform: [{ rotate: '135deg' }] }}
          />
        </View>
      </View>
    );
  }

  const deposit = tx.kind === 'deposit';
  const background = pending
    ? colors.pendingSurface
    : incoming
      ? colors.incomingSurface
      : colors.outgoingSurface;

  const source = pending
    ? require('@/assets/icons/home/timer.svg')
    : deposit
      ? require('@/assets/icons/transactions/plus-deposit.svg')
      : incoming
        ? require('@/assets/icons/home/arrow-in.svg')
        : require('@/assets/icons/home/arrow-out.svg');

  // The Figma arrow is an up arrow rotated: ↘ for incoming, ↗ for outgoing.
  const rotate = pending || deposit ? undefined : incoming ? '135deg' : '45deg';

  return (
    <View
      style={[
        styles.badge,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: background },
      ]}
    >
      <Image
        source={source}
        style={{
          width: iconSize,
          height: iconSize,
          transform: rotate ? [{ rotate }] : undefined,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cornerBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    backgroundColor: colors.incomingSurface,
    borderWidth: 2,
    borderColor: colors.background,
  },
});
