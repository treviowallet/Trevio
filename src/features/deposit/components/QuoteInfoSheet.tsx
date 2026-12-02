import { StyleSheet, View } from 'react-native';

import { Button, Sheet, spacing, Text } from '@/design-system';

import type { Quote } from '../api';
import type { DepositAsset } from '../assets';
import { formatRate } from '../format';
import { SummaryRow } from './SummaryRow';

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: DepositAsset;
  quote: Quote | null;
};

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** "Cotação do dólar" — how the price on the amount screen is set. */
export function QuoteInfoSheet({ visible, onClose, asset, quote }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} showClose={false} showHandle>
      <View style={styles.header}>
        <Text variant="title3" accessibilityRole="header" style={styles.center}>
          Cotação aplicada
        </Text>
        <Text variant="footnote" color="textTertiary" style={styles.center}>
          Veja a cotação utilizada na sua compra.
        </Text>
      </View>

      <View style={styles.rows}>
        <SummaryRow
          flushTop
          flag={asset.flag}
          label="Cotação atual"
          value={quote ? `1 ${asset.fiatName} digital = ${formatRate(quote.rate)}` : '—'}
        />
        <SummaryRow
          last
          label="Última atualização"
          value={quote ? TIME.format(new Date(quote.marketTime)) : '—'}
        />
      </View>

      <Text variant="footnote" color="textRowSecondary" style={styles.note}>
        A cotação é atualizada a cada 30 segundos e fixada quando você gera o Pix.
      </Text>

      <Button title="Entendi" variant="secondary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  header: {
    alignSelf: 'stretch',
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
  rows: {
    alignSelf: 'stretch',
  },
  note: {
    alignSelf: 'stretch',
  },
});
