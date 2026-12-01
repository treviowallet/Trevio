import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import {
  colors,
  PressableScale,
  radius,
  scale,
  spacing,
  StepLayout,
  Text,
} from '@/design-system';
import { ACCOUNTS, type AccountCurrency } from '@/features/accounts/currencies';
import { useSendDraft } from '@/features/send/store';
import { useWalletSummary } from '@/features/wallet/queries';
import { currencySymbol, formatCurrency, HIDDEN_AMOUNT } from '@/lib/money/format';
import { usePreferences } from '@/stores/preferences';

/** Row titles from Figma ("USDT (Dólar americano)"…). */
const TITLES: Record<AccountCurrency, string> = {
  USD: 'USDT (Dólar americano)',
  EUR: 'Euro (Euro digital)',
  BRL: 'Real',
};

/** Figma "1. Usuário seleciona de onde deseja enviar do seus fundos". */
export default function SendSourceScreen() {
  const { data: wallet } = useWalletSummary();
  const hideBalance = usePreferences((s) => s.hideBalance);
  const setSource = useSendDraft((s) => s.setSource);

  const choose = (id: AccountCurrency) => {
    setSource(id);
    router.push('/send/recipient');
  };

  return (
    <StepLayout title="De onde deseja enviar?">
      <View style={styles.list}>
        {ACCOUNTS.map((account) => {
          const balance = wallet?.balances[account.id];
          const amount =
            balance === undefined
              ? ' '
              : hideBalance
                ? `${currencySymbol(account.id)} ${HIDDEN_AMOUNT}`
                : formatCurrency(balance, account.id);
          return (
            <PressableScale
              key={account.id}
              pressedScale={0.98}
              accessibilityLabel={`${TITLES[account.id]}, saldo ${amount}`}
              onPress={() => choose(account.id)}
              style={styles.row}
            >
              <View style={styles.rowLeft}>
                <Image source={account.flag} style={styles.flag} />
                <View style={styles.texts}>
                  <Text variant="label" color="textStrong">
                    {TITLES[account.id]}
                  </Text>
                  <Text variant="caption" color="textRowSecondary">
                    {amount}
                  </Text>
                </View>
              </View>
              <Image
                source={require('@/assets/icons/deposit/caret-right.svg')}
                style={styles.caret}
              />
            </PressableScale>
          );
        })}
      </View>
    </StepLayout>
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
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  texts: {
    gap: 2,
  },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
  },
  caret: {
    width: scale(14),
    height: scale(14),
  },
});
