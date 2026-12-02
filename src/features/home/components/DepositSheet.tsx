import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { colors, PressableScale, radius, scale, Sheet, spacing, Text } from '@/design-system';

import { AnimatedCoins } from './AnimatedCoins';

type Props = {
  visible: boolean;
  onClose: () => void;
  onPix: () => void;
  onCrypto: () => void;
};

/** Figma "1. Fluxo de depósito USDT": "Adicionar dinheiro" floating sheet. */
export function DepositSheet({ visible, onClose, onPix, onCrypto }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      <AnimatedCoins style={styles.coins} />

      <View style={styles.header}>
        <Text variant="title3" accessibilityRole="header">
          Adicionar dinheiro
        </Text>
        <Text variant="footnote" color="textTertiary">
          Escolha como deseja adicionar saldo à sua conta
        </Text>
      </View>

      <View style={styles.methods}>
        <MethodRow
          position="top"
          title="Comprar com Pix"
          subtitle="Compre dólar ou euro com reais"
          icon={require('@/assets/icons/home/pix.svg')}
          onPress={onPix}
        />
        <MethodRow
          position="bottom"
          title="Cripto"
          subtitle="Transfira de outra carteira"
          icon={require('@/assets/icons/home/circles-three.svg')}
          onPress={onCrypto}
        />
      </View>
    </Sheet>
  );
}

type MethodRowProps = {
  position: 'top' | 'bottom';
  title: string;
  subtitle: string;
  icon: number;
  onPress: () => void;
};

function MethodRow({ position, title, subtitle, icon, onPress }: MethodRowProps) {
  return (
    <PressableScale
      pressedScale={0.98}
      onPress={onPress}
      accessibilityLabel={`${title}. ${subtitle}`}
      style={[styles.row, position === 'top' ? styles.rowTop : styles.rowBottom]}
    >
      <View style={styles.rowLeft}>
        <View style={styles.rowIcon}>
          <Image source={icon} style={styles.rowIconImage} />
        </View>
        <View style={styles.rowTexts}>
          <Text variant="label" color="textTitle">
            {title}
          </Text>
          <Text variant="caption" color="textRowSecondary">
            {subtitle}
          </Text>
        </View>
      </View>
      <Image source={require('@/assets/icons/home/caret-right.svg')} style={styles.caret} />
    </PressableScale>
  );
}

const ROW_RADIUS = radius.lg;

const styles = StyleSheet.create({
  coins: {
    width: scale(267),
    height: scale(117),
  },
  header: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  methods: {
    alignSelf: 'stretch',
  },
  row: {
    height: scale(72),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.sm,
    paddingRight: spacing.md,
    backgroundColor: colors.surfaceMuted,
  },
  rowTop: {
    borderTopLeftRadius: ROW_RADIUS,
    borderTopRightRadius: ROW_RADIUS,
  },
  rowBottom: {
    borderBottomLeftRadius: ROW_RADIUS,
    borderBottomRightRadius: ROW_RADIUS,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
    // Keep longer subtitles clear of the caret.
    marginRight: spacing.xs,
  },
  rowIcon: {
    width: scale(40),
    height: scale(40),
    borderRadius: scale(20),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceIconSoft,
  },
  rowIconImage: {
    width: scale(20),
    height: scale(20),
  },
  rowTexts: {
    flex: 1,
    gap: spacing.xxs,
  },
  caret: {
    width: scale(14),
    height: scale(14),
  },
});
