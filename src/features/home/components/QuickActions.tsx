import { Image } from 'expo-image';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { PillButton, scale, spacing } from '@/design-system';

type Props = {
  onSend: () => void;
  onDeposit: () => void;
  /** Gets the tap event: the scanner grows out of the touch point. */
  onPay: (event: GestureResponderEvent) => void;
};

/** Enviar · Depositar · Pagar */
export function QuickActions({ onSend, onDeposit, onPay }: Props) {
  return (
    <View style={styles.row}>
      <PillButton
        label="Enviar"
        icon={<Image source={require('@/assets/icons/home/paper-plane.svg')} style={styles.icon} />}
        onPress={onSend}
      />
      <PillButton
        label="Depositar"
        icon={<Image source={require('@/assets/icons/home/plus.svg')} style={styles.icon} />}
        onPress={onDeposit}
      />
      <PillButton
        label="Pagar"
        icon={<Image source={require('@/assets/icons/home/scan.svg')} style={styles.icon} />}
        onPress={onPay}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  icon: {
    width: scale(18),
    height: scale(18),
  },
});
