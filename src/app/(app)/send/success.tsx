import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Button,
  colors,
  duration,
  easing,
  scale,
  screenGutter,
  spacing,
  Text,
} from '@/design-system';
import { InstitutionLogo, ReviewRow } from '@/features/send/components/ReviewRow';
import { flagOfAccount, flagOfToken, formatSendAmount, pairFor } from '@/features/send/conversion';
import { isWalletKey, networkForKey } from '@/features/send/keys';
import { useSendDraft } from '@/features/send/store';
import { useTransactionDetails } from '@/features/transactions/details';
import { NETWORKS } from '@/lib/crypto/networks';
import { playUiSound } from '@/lib/sound/uiSounds';

/** Figma "8. Sucesso". */
export default function SendSuccessScreen() {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const source = useSendDraft((s) => s.source);
  const recipient = useSendDraft((s) => s.recipient);
  const amountCents = useSendDraft((s) => s.amountCents);
  const receiveCents = useSendDraft((s) => s.receiveCents);
  const result = useSendDraft((s) => s.result);
  const showDetails = useTransactionDetails((s) => s.show);

  // The same short, quiet "done" sound as a finished refresh.
  useEffect(() => {
    playUiSound('refreshDone');
  }, []);

  if (!source || !recipient) return null;
  const wallet = isWalletKey(recipient.keyType);
  const pair = pairFor(source, wallet);
  const institution = wallet
    ? NETWORKS[networkForKey(recipient.keyType)!].label
    : recipient.institution;

  const enter = (delay: number) =>
    reducedMotion ? undefined : FadeInDown.delay(delay).duration(duration.slow).easing(easing.out);

  return (
    <View
      style={[
        styles.screen,
        { paddingTop: insets.top + scale(60), paddingBottom: Math.max(insets.bottom, spacing.lg) },
      ]}
    >
      {/* Done: no swipe back into the PIN / processing screens. */}
      <Stack.Screen options={{ gestureEnabled: false }} />

      <View style={styles.content}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(duration.slow).easing(easing.out)}
        >
          <Image
            source={require('@/assets/images/send-success.svg')}
            style={styles.illustration}
            accessibilityIgnoresInvertColors
          />
        </Animated.View>

        <Animated.View entering={enter(120)} style={styles.section}>
          <Text variant="title2" accessibilityRole="header">
            Transferência realizada!
          </Text>
          <View style={styles.rows}>
            <ReviewRow
              label="Valor enviado"
              value={formatSendAmount(amountCents, pair.from)}
              icon={flagOfAccount(source)}
            />
            <ReviewRow
              label="Valor recebido"
              value={formatSendAmount(receiveCents, pair.to)}
              icon={flagOfToken(pair.to)}
            />
            <ReviewRow
              label={wallet ? 'Carteira' : 'Destinatário'}
              value={wallet ? recipient.key : recipient.name}
            />
            <ReviewRow
              label={wallet ? 'Rede' : 'Instituição financeira'}
              value={institution}
              trailing={<InstitutionLogo name={institution} logo={recipient.institutionLogo} />}
            />
          </View>
        </Animated.View>
      </View>

      <Animated.View entering={enter(240)} style={styles.actions}>
        <Button
          title="Ver comprovante"
          disabled={!result}
          onPress={() => result && showDetails(result)}
          icon={
            <Image
              source={require('@/assets/icons/send/receipt-white.svg')}
              style={styles.buttonIcon}
            />
          }
        />
        <Button title="Voltar ao início" variant="secondary" onPress={() => router.dismissTo('/')} />
      </Animated.View>    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: screenGutter,
    backgroundColor: colors.background,
  },
  content: {
    gap: spacing.lg,
  },
  illustration: {
    width: scale(157),
    height: scale(137),
  },
  section: {
    gap: spacing.md,
  },
  rows: {
    gap: spacing.xs,
  },
  actions: {
    gap: spacing.sm,
  },
  buttonIcon: {
    width: scale(20),
    height: scale(20),
  },
});
