import { Image } from 'expo-image';
import { useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  colors,
  duration,
  easing,
  GlassSurface,
  PressableScale,
  radius,
  scale,
  spacing,
  Text,
} from '@/design-system';

import { ProgressGauge } from './ProgressGauge';

type Props = {
  /** Setup steps already done. */
  completed: number;
  total: number;
  onPress: () => void;
  /** Called once the banner has finished collapsing. */
  onDismiss: () => void;
  /** Outer spacing; use padding (not margin) so it collapses with the card. */
  style?: StyleProp<ViewStyle>;
};

const RING = scale(50);
const CLOSE = scale(18);

/** Figma "Página inicial" → "Finalize sua configuração" card under the quick actions. */
export function SetupBanner({ completed, total, onPress, onDismiss, style }: Props) {
  const reducedMotion = useReducedMotion();
  // Closing: fades and shrinks to nothing, so the list below glides up with
  // it instead of jumping once it's gone.
  const [measured, setMeasured] = useState(0);
  const progress = useSharedValue(1);
  const collapsing = useSharedValue(false);
  // Clip only while closing; otherwise the card's shadow must show.
  const [closing, setClosing] = useState(false);

  const dismiss = () => {
    if (reducedMotion || measured === 0) {
      onDismiss();
      return;
    }
    setClosing(true);
    collapsing.set(true);
    progress.set(
      withTiming(0, { duration: duration.base + 60, easing: easing.out }, (finished) => {
        if (finished) runOnJS(onDismiss)();
      }),
    );
  };

  const collapseStyle = useAnimatedStyle(() =>
    collapsing.get()
      ? { height: measured * progress.get(), opacity: progress.get() }
      : { opacity: 1 },
  );

  return (
    // The close button is a sibling of the card, not nested in its button.
    <Animated.View
      style={[closing && styles.clip, style, collapseStyle]}
      onLayout={(e) => !measured && setMeasured(e.nativeEvent.layout.height)}
    >
      <View>
        <PressableScale
          haptic={false}
          pressedScale={0.98}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`Finalize sua configuração. ${completed} de ${total} etapas concluídas`}
          style={styles.card}
        >
          {/* Glass behind the content (Liquid Glass on iOS 26, blur elsewhere). */}
          <GlassSurface strength="subtle" style={styles.glass} />
          <View style={styles.texts}>
            <Text variant="label" color="textStrong">
              Finalize sua configuração
            </Text>
            <Text variant="caption" color="textRowSecondary" style={styles.subtitle}>
              {`Complete ${total} etapas para começar a usar a Trevio`}
            </Text>
          </View>

          <View accessibilityElementsHidden importantForAccessibility="no">
            <ProgressGauge value={completed} total={total} size={RING} />
          </View>
        </PressableScale>

        <PressableScale
          onPress={dismiss}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Fechar"
          style={styles.close}
        >
          <Image source={require('@/assets/icons/setup/x.svg')} style={styles.closeIcon} />
        </PressableScale>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    paddingLeft: scale(20),
    // Leaves room for the close button: the ring sits 42pt from the edge.
    paddingRight: scale(42),
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
  },
  glass: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.lg,
    // Toned down: just a hint of glass over the white Home.
    opacity: 0.35,
  },
  texts: {
    flex: 1,
    gap: spacing.xxs,
    justifyContent: 'center',
  },
  subtitle: {
    maxWidth: scale(181),
  },
  close: {
    position: 'absolute',
    top: spacing.xs,
    right: spacing.xs,
    width: CLOSE,
    height: CLOSE,
    borderRadius: CLOSE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceClose,
  },
  closeIcon: {
    width: scale(12),
    height: scale(12),
  },
});
