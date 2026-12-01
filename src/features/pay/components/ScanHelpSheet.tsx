import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Button, colors, scale, Sheet, spacing, Text } from '@/design-system';
import { getDepositAsset } from '@/features/deposit/assets';

type Props = {
  visible: boolean;
  onClose: () => void;
};

const ICON = scale(40);

/** "O que posso escanear?" — the payment methods the scanner understands. */
export function ScanHelpSheet({ visible, onClose }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} showClose={false} showHandle>
      <View style={styles.header}>
        <Text variant="title3" accessibilityRole="header">
          Meios de pagamento
        </Text>
        <Text variant="footnote" color="textTertiary">
          Escaneie o QR Code de um dos meios de pagamento aceitos.
        </Text>
      </View>

      <View style={styles.list}>
        <Text variant="caption" color="textRowSecondary" style={styles.groupLabel}>
          REAL
        </Text>
        <Method
          icon={require('@/assets/icons/transactions/pix-brand.svg')}
          title="Pix"
          subtitle="QR Code de cobrança ou Pix copia e cola"
        />
        <Text variant="caption" color="textRowSecondary" style={styles.groupLabel}>
          CRIPTO
        </Text>
        <Method
          icon={getDepositAsset('USDT').flag}
          round
          title="Carteiras cripto"
          subtitle="Endereços USDT nas redes Solana, Base, Tron, Ethereum e Polygon"
        />
      </View>

      <Button title="Entendi" variant="secondary" onPress={onClose} />
    </Sheet>
  );
}

type MethodProps = {
  icon: number | object;
  title: string;
  subtitle: string;
  /** Photo-like icons fill the circle. */
  round?: boolean;
};

function Method({ icon, title, subtitle, round }: MethodProps) {
  return (
    <View style={styles.method}>
      <View style={styles.iconCircle}>
        <Image source={icon} style={round ? styles.iconFill : styles.icon} />
      </View>
      <View style={styles.methodTexts}>
        <Text variant="label" color="textStrong">
          {title}
        </Text>
        <Text variant="caption" color="textRowSecondary">
          {subtitle}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    alignSelf: 'stretch',
    gap: spacing.xxs,
  },
  list: {
    alignSelf: 'stretch',
    gap: spacing.sm,
  },
  groupLabel: {
    letterSpacing: 0.6,
    marginTop: spacing.xxs,
  },
  method: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconCircle: {
    width: ICON,
    height: ICON,
    borderRadius: ICON / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: colors.primarySurface,
  },
  icon: {
    width: scale(20),
    height: scale(20),
  },
  iconFill: {
    width: ICON,
    height: ICON,
  },
  methodTexts: {
    flex: 1,
    gap: 2,
  },
});
