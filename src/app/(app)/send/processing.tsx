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
import { centsToDecimal } from '@/features/deposit/math';
import { sendTransfer } from '@/features/send/api';
import { pairFor } from '@/features/send/conversion';
import { isWalletKey } from '@/features/send/keys';
import { useSendDraft } from '@/features/send/store';
import { debitAccount } from '@/features/wallet/credits';

/** The bar fills over about as long as the transfer takes. */
const PROGRESS_MS = 2400;

/**
 * Figma "7. Loading processando": the animated coin (Figma motion, 3s loop)
 * while the transfer settles. No way back from here — it's already sent.
 */
export default function SendProcessingScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.set(withTiming(0.92, { duration: PROGRESS_MS, easing: Easing.out(Easing.cubic) }));

    const { source, recipient, amountCents, receiveCents, fiatCents, setResult } =
      useSendDraft.getState();
    if (!source || !recipient) {
      router.dismissTo('/');
      return;
    }
    const pair = pairFor(source, isWalletKey(recipient.keyType));
    let alive = true;

    sendTransfer({
      recipient,
      amount: centsToDecimal(amountCents),
      token: pair.from,
      fiatAmount: centsToDecimal(pair.to === 'BRL' ? receiveCents : fiatCents),
      feeBRL: '0.00',
    })
      .then((transaction) => {
        if (!alive) return;
        debitAccount(queryClient, transaction, source);
        setResult(transaction);
        progress.set(withTiming(1, { duration: 200 }));
        setTimeout(() => alive && router.replace('/send/success'), 220);
      })
      .catch(() => {
        if (!alive) return;
        toast.error('Não foi possível enviar. Tente novamente.');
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
          Processando transferência...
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
