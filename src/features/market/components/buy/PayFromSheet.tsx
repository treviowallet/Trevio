import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { colors, PressableScale, radius, scale, Sheet, spacing, Text } from '@/design-system';
import { ACCOUNTS, type AccountCurrency } from '@/features/accounts/currencies';
import { currencySymbol, formatCurrency, HIDDEN_AMOUNT } from '@/lib/money/format';
import { usePreferences } from '@/stores/preferences';

/** Same row titles as the send flow's "De onde deseja enviar?". */
const TITLES: Record<AccountCurrency, string> = {
  USD: 'USDT (Dólar americano)',
  EUR: 'Euro (Euro digital)',
  BRL: 'Real',
};

type Props = {
  visible: boolean;
  onClose: () => void;
  selected: AccountCurrency;
  balances: Record<AccountCurrency, string> | undefined;
  onSelect: (account: AccountCurrency) => void;
};

/** "Pagar com": which balance a coin purchase is paid from. */
export function PayFromSheet({ visible, onClose, selected, balances, onSelect }: Props) {
  const hideBalance = usePreferences((s) => s.hideBalance);

  return (
    <Sheet visible={visible} onClose={onClose} showClose={false} showHandle>
      <Text variant="title3" accessibilityRole="header">
        Pagar com
      </Text>
      <View style={styles.list}>
        {ACCOUNTS.map((account) => {
          const balance = balances?.[account.id];
          const amount =
            balance === undefined
              ? ' '
              : hideBalance
                ? `${currencySymbol(account.id)} ${HIDDEN_AMOUNT}`
                : formatCurrency(balance, account.id);
          const active = account.id === selected;
          return (
            <PressableScale
              key={account.id}
              pressedScale={0.98}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${TITLES[account.id]}, saldo ${amount}`}
              onPress={() => onSelect(account.id)}
              style={[styles.row, active && styles.rowActive]}
            >
              <Image source={account.flag} style={styles.flag} />
              <View style={styles.texts}>
                <Text variant="label" color="textStrong">
                  {TITLES[account.id]}
                </Text>
                <Text variant="caption" color="textRowSecondary">
                  {amount}
                </Text>
              </View>
            </PressableScale>
          );
        })}
      </View>
    </Sheet>
  );
}

const FLAG = scale(24);

const styles = StyleSheet.create({
  list: {
    gap: spacing.sm,
  },
  row: {
    height: scale(52),
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  rowActive: {
    borderColor: colors.primary,
  },
  texts: {
    gap: 2,
  },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
  },
});
