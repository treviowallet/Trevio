import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors, duration, easing, PressableScale, radius, scale, spacing } from '@/design-system';

import { getAccount, nextAccount, type AccountCurrency } from '../currencies';

type Props = {
  currency: AccountCurrency;
  onPress: () => void;
};

const PILL = scale(40);
const FLAG = scale(24);
/** Where the previous account's flag rests: up, slightly right, smaller, behind. */
const PEEK_Y = -scale(15);
const PEEK_X = scale(6);
const PEEK_SCALE = 0.78;

/**
 * Figma currency pill (flag + swap badge). Switching accounts brings the new
 * flag forward while the previous one slides up behind it and stays half
 * hidden at the top edge of the pill. Ease-out timing only — no springs.
 */
export function CurrencyPill({ currency, onPress }: Props) {
  const reducedMotion = useReducedMotion();
  const account = getAccount(currency);

  // The flag peeking behind: the account we just left (on first render, the
  // next one — a hint that there's more than one account).
  const [shown, setShown] = useState(currency);
  const [previous, setPrevious] = useState(() => nextAccount(currency).id);
  if (currency !== shown) {
    setPrevious(shown);
    setShown(currency);
  }

  const progress = useSharedValue(1);
  useEffect(() => {
    if (reducedMotion) return;
    progress.set(0);
    progress.set(withTiming(1, { duration: duration.slow, easing: easing.out }));
  }, [shown, progress, reducedMotion]);

  // Previous flag: front position → peek position.
  const previousStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      transform: [
        { translateX: interpolate(p, [0, 1], [0, PEEK_X]) },
        { translateY: interpolate(p, [0, 1], [0, PEEK_Y]) },
        { scale: interpolate(p, [0, 1], [1, PEEK_SCALE]) },
      ],
    };
  });

  // New flag: grows in from slightly smaller and transparent.
  const currentStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: interpolate(p, [0, 0.6], [0, 1], 'clamp'),
      transform: [{ scale: interpolate(p, [0, 1], [0.6, 1]) }],
    };
  });

  return (
    <PressableScale
      accessibilityLabel={`Conta em ${account.name}`}
      accessibilityHint="Toque para trocar de moeda"
      pressedScale={0.94}
      onPress={onPress}
      style={styles.pill}
    >
      <View style={styles.stack}>
        <Animated.View style={[styles.flagWrap, previousStyle]}>
          <Image source={getAccount(previous).flag} style={styles.flag} />
        </Animated.View>
        <Animated.View style={[styles.flagWrap, currentStyle]}>
          <Image source={account.flag} style={styles.flag} />
        </Animated.View>
      </View>
      <View style={styles.swapBadge}>
        <Image source={require('@/assets/icons/home/swap.svg')} style={styles.swapIcon} />
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: PILL,
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: spacing.xs,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
    // Clips the peeking flag at the top edge, like the reference.
    overflow: 'hidden',
  },
  stack: {
    width: FLAG,
    height: FLAG,
    marginRight: -scale(12),
  },
  flagWrap: {
    ...StyleSheet.absoluteFill,
  },
  flag: {
    width: FLAG,
    height: FLAG,
    borderRadius: FLAG / 2,
  },
  swapBadge: {
    width: scale(12),
    height: scale(12),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderRadius: scale(4),
  },
  swapIcon: {
    width: scale(10),
    height: scale(10),
  },
});
