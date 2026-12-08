import { StyleSheet, View } from 'react-native';

import { Button, Sheet, spacing, Text } from '@/design-system';

import { startPixPurchase } from '../../buy';

type Props = {
  visible: boolean;
  onClose: () => void;
  symbol: string;
};

/**
 * Shown when "Comprar" is tapped on a coin Trevio can't sell yet: says so
 * plainly and offers what can be bought today (USDT via Pix).
 */
export function BuySheet({ visible, onClose, symbol }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} showClose={false} showHandle>
      <View style={styles.texts}>
        <Text variant="title3" accessibilityRole="header" style={styles.center}>
          Compra de {symbol} em breve
        </Text>
        <Text variant="footnote" color="textTertiary" style={styles.center}>
          Por enquanto, a Trevio vende dólar digital (USDT) e euro digital (EURC) direto com Pix.
          Outras criptomoedas chegam em breve.
        </Text>
      </View>
      <View style={styles.actions}>
        <Button
          title="Comprar USDT com Pix"
          onPress={() => {
            onClose();
            startPixPurchase('USDT');
          }}
        />
        <Button title="Entendi" variant="secondary" onPress={onClose} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  texts: {
    gap: spacing.xs,
  },
  center: {
    textAlign: 'center',
  },
  actions: {
    gap: spacing.xs,
  },
});
