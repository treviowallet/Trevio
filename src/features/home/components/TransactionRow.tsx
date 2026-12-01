import { StyleSheet, View } from 'react-native';

import { colors, PressableScale, radius, scale, spacing, Text } from '@/design-system';
import { TransactionIcon } from '@/features/transactions/components/TransactionIcon';
import type { Transaction } from '@/features/wallet/api';
import { formatRelativeDateTime } from '@/lib/date/format';
import { formatCounterparty } from '@/lib/format/counterparty';
import { formatBRL, formatToken, HIDDEN_AMOUNT } from '@/lib/money/format';

type Props = {
  transaction: Transaction;
  hidden: boolean;
  onPress?: () => void;
  /** Gray card background (Transações screen); pending rows always have it. */
  card?: boolean;
};

const ICON = scale(40);
const ARROW = scale(20);

/** Figma "Transaction": direction icon, title + time, token + fiat amounts. */
export function TransactionRow({ transaction: tx, hidden, onPress, card }: Props) {
  const incoming = tx.direction === 'in';
  const pending = tx.status === 'pending';
  const amount = hidden ? `${HIDDEN_AMOUNT} ${tx.token}` : formatToken(tx.amount, tx.token);
  // On-chain crypto-to-crypto: just the token amount — no value in reais.
  const fiat = tx.crypto ? null : hidden ? `R$ ${HIDDEN_AMOUNT}` : formatBRL(tx.fiatAmount);
  const subtitle = pending ? 'Pagamento pendente' : formatRelativeDateTime(tx.createdAt);
  const action = pending ? 'Compra pendente' : incoming ? 'Recebido de' : 'Enviado para';

  return (
    <PressableScale
      haptic={false}
      pressedScale={0.98}
      onPress={onPress}
      accessibilityLabel={`${action} ${tx.title}, ${amount}, ${subtitle}`}
      style={[styles.row, (pending || card) && styles.rowPending]}
    >
      <View style={styles.left}>
        <TransactionIcon transaction={tx} size={ICON} iconSize={ARROW} />
        <View style={styles.texts}>
          <Text variant="label" color="textStrong" numberOfLines={1}>
            {formatCounterparty(tx.title)}
          </Text>
          <Text variant="caption" color="textRowSecondary">
            {subtitle}
          </Text>
        </View>
      </View>

      <View style={styles.right}>
        <Text variant="label" color="textStrong">
          {amount}
        </Text>
        {fiat !== null && (
          <Text variant="caption" color="textRowSecondary">
            {fiat}
          </Text>
        )}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    height: scale(60),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.lg,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  rowPending: {
    backgroundColor: colors.surface,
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
