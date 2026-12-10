import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button, scale, spacing, StepLayout, Text } from '@/design-system';
import { getAccount } from '@/features/accounts/currencies';
import { centsToDecimal } from '@/features/deposit/math';
import {
  formatCoinPrice,
  formatUnits,
  unitsFor,
  useCoinPurchase,
} from '@/features/market/purchase';
import { ReviewRow } from '@/features/send/components/ReviewRow';
import { formatCurrency } from '@/lib/money/format';

/** Same account names as the send flow's source list. */
const PAY_WITH: Record<string, string> = {
  USD: 'Saldo em USDT (Dólar americano)',
  EUR: 'Saldo em euro digital',
  BRL: 'Saldo em reais',
};

/** Review of a coin purchase before it's confirmed. */
export default function BuyReviewScreen() {
  const coin = useCoinPurchase((s) => s.coin);
  const source = useCoinPurchase((s) => s.source);
  const payCents = useCoinPurchase((s) => s.payCents);
  const price = useCoinPurchase((s) => s.price);

  if (!coin) return null;
  const symbol = coin.symbol.toUpperCase();
  const editAmount = () => router.back();

  return (
    <StepLayout
      title={`Revisar compra de ${symbol}`}
      scrollable
      footer={
        <View style={styles.footer}>
          <Button title="Confirmar compra" onPress={() => router.replace('/buy/processing')} />
          <Text variant="micro" color="textLegal" style={styles.center}>
            Ao confirmar, você concorda com os termos da transação
          </Text>
        </View>
      }
    >
      <View>
        <View style={styles.rows}>
          <ReviewRow
            label="Você paga"
            value={formatCurrency(centsToDecimal(payCents), source)}
            icon={getAccount(source).flag}
            onEdit={editAmount}
          />
          <ReviewRow
            label="Você recebe (aproximado)"
            value={formatUnits(unitsFor(payCents, price), symbol)}
            icon={coin.image ? { uri: coin.image } : undefined}
            onEdit={editAmount}
          />
          <ReviewRow label="Cotação" value={`1 ${symbol} = ${formatCoinPrice(price, source)}`} />
          <ReviewRow label="Pagar com" value={PAY_WITH[source] ?? source} />
          <ReviewRow label="Fonte do preço" value="CoinGecko · atualizado a cada minuto" />
        </View>

        <View style={styles.note}>
          <Image source={require('@/assets/icons/send/check-circle.svg')} style={styles.noteIcon} />
          <Text variant="footnote" color="textRowSecondary" style={styles.noteText}>
            A quantidade final pode variar um pouco com o preço no momento da compra.
          </Text>
        </View>
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  rows: {
    paddingBottom: spacing.md,
    gap: spacing.xs,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
  },
  noteIcon: {
    width: scale(16),
    height: scale(16),
  },
  noteText: {
    flex: 1,
  },
  footer: {
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
});
