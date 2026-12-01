import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { sizes } from '../tokens';
import { PressableScale } from './PressableScale';

const HIT_SLOP = (sizes.minHitTarget - sizes.icon) / 2;

export function BackButton({ onPress }: { onPress?: () => void }) {
  return (
    <PressableScale
      accessibilityLabel="Voltar"
      haptic={false}
      pressedScale={0.9}
      hitSlop={HIT_SLOP}
      onPress={onPress ?? (() => router.back())}
      style={styles.base}
    >
      <Image source={require('@/assets/icons/arrow-left.svg')} style={styles.icon} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    width: sizes.icon,
    height: sizes.icon,
  },
  icon: {
    width: sizes.icon,
    height: sizes.icon,
  },
});
