import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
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
  toast,
} from '@/design-system';
import { BiometryGlyph } from '@/features/onboarding/components/BiometryGlyph';
import { authenticateWithBiometrics, getAvailableBiometry, type Biometry } from '@/lib/biometrics';
import { usePreferences } from '@/stores/preferences';

const BADGE = scale(88);
const GLYPH = scale(44);

const goToSuccess = () => router.replace('/onboarding/success');

/**
 * Right after the PIN is confirmed (account already created): offer Face ID /
 * Touch ID as an extra layer for confirming transactions. Not in Figma —
 * follows the Success screen's layout. Skipped automatically when the device
 * has no biometrics set up. The PIN keeps working either way.
 */
export default function BiometricsScreen() {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const setBiometricsEnabled = usePreferences((s) => s.setBiometricsEnabled);
  const [biometry, setBiometry] = useState<Biometry | null | undefined>(undefined);
  const [authenticating, setAuthenticating] = useState(false);

  useEffect(() => {
    let alive = true;
    void getAvailableBiometry().then((result) => {
      if (!alive) return;
      if (result) setBiometry(result);
      else goToSuccess();
    });
    return () => {
      alive = false;
    };
  }, []);

  const enable = async () => {
    if (!biometry || authenticating) return;
    setAuthenticating(true);
    const result = await authenticateWithBiometrics(`Ativar ${biometry.label}`);
    setAuthenticating(false);

    if (result === 'success') {
      setBiometricsEnabled(true);
      toast.success(`${biometry.label} ativado`);
      goToSuccess();
    } else if (result === 'failed') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.error(`Não foi possível ativar o ${biometry.label}. Tente novamente.`);
    }
    // Cancelled: stay here, the user can try again or skip.
  };

  const skip = () => {
    setBiometricsEnabled(false);
    goToSuccess();
  };

  const enter = (delay: number) =>
    reducedMotion ? undefined : FadeInDown.delay(delay).duration(duration.slow).easing(easing.out);

  return (
    <View style={[styles.screen, { paddingBottom: Math.max(insets.bottom, scale(32)) }]}>
      {/* No swipe-back: the account (and PIN) already exist. */}
      <Stack.Screen options={{ gestureEnabled: false }} />

      {!biometry ? (
        <View style={styles.content}>
          <ActivityIndicator color={colors.textPlaceholder} />
        </View>
      ) : (
        <>
          <View style={styles.content}>
            <Animated.View
              entering={reducedMotion ? undefined : FadeIn.duration(duration.slow).easing(easing.out)}
              style={styles.badge}
            >
              <BiometryGlyph kind={biometry.kind} size={GLYPH} />
            </Animated.View>

            <Animated.View entering={enter(150)} style={styles.text}>
              <Text variant="title2" style={styles.center} accessibilityRole="header">
                {`Ativar ${biometry.label}?`}
              </Text>
              <Text variant="body" color="textTertiary" style={styles.center}>
                {`Adicione uma camada extra de segurança: use o ${biometry.label} para confirmar suas transações. Seu PIN continua valendo.`}
              </Text>
            </Animated.View>
          </View>

          <Animated.View entering={enter(300)} style={styles.actions}>
            <Button
              title={`Ativar ${biometry.label}`}
              onPress={enable}
              loading={authenticating}
            />
            <Button
              title="Agora não"
              variant="secondary"
              onPress={skip}
              disabled={authenticating}
            />
          </Animated.View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: screenGutter,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
  },
  badge: {
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySurface,
  },
  text: {
    gap: spacing.xs,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  center: {
    textAlign: 'center',
  },
  actions: {
    gap: spacing.sm,
  },
});
