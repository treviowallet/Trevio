import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedSvg, colors, scale, screenGutter, spacing, Text, toast } from '@/design-system';
import { buyCoin, useCoinPurchase } from '@/features/market/purchase';
import { debitAccount } from '@/features/wallet/credits';

/** The bar fills over about as long as the purchase takes. */
const PROGRESS_MS = 2400;

/** Same animated coin as the send flow while the (mock) purchase settles. */
export default function BuyProcessingScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.set(withTiming(0.92, { duration: PROGRESS_MS, easing: Easing.out(Easing.cubic) }));

    const { coin, source, payCents, fiatCents, setResult } = useCoinPurchase.getState();
    if (!coin) {
      router.dismissTo('/');
      return;
    }
    let alive = true;

    buyCoin({ coin, source, payCents, fiatCents })
      .then((transaction) => {
        if (!alive) return;
        debitAccount(queryClient, transaction, source);
        setResult(transaction);
        progress.set(withTiming(1, { duration: 200 }));
        setTimeout(() => alive && router.replace('/buy/success'), 220);
      })
      .catch(() => {
        if (!alive) return;
        toast.error('Não foi possível concluir a compra. Tente novamente.');
        router.back();
      });

    return () => {
      alive = false;
    };
  }, [progress, queryClient]);

  const barStyle = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));

  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom + scale(56) }]}>
      {/* Already on its way: no swipe back. */}
      <Stack.Screen options={{ gestureEnabled: false }} />

      <AnimatedSvg
        source={require('@/assets/animations/send-processing.svg')}
        style={styles.illustration}
      />

      <View style={styles.texts}>
        <Text variant="title2" accessibilityRole="header" accessibilityLiveRegion="polite">
          Processando compra...
        </Text>
        <View style={styles.track} accessibilityRole="progressbar">
          <Animated.View style={[styles.bar, barStyle]} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: spacing.lg,
    paddingHorizontal: screenGutter,
    backgroundColor: colors.background,
  },
  illustration: {
    width: scale(162),
    height: scale(142),
  },
  texts: {
    gap: spacing.lg,
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: colors.surfaceMuted,
  },
  bar: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
});
