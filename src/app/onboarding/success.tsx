import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Button, colors, duration, easing, scale, screenGutter, spacing, Text } from '@/design-system';
import { useSignUpDraft } from '@/features/onboarding/store';
import { useSession } from '@/stores/session';

const BADGE = scale(72);
const CHECK = scale(32);
const CHECK_LENGTH = 30;

const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * End of sign-up. NOT in Figma — the "Success page" frame there is a copy of
 * the PIN screen — so this follows the visual language of the "Verificado" chip.
 */
export default function SuccessScreen() {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const name = useSignUpDraft((s) => s.name);
  const username = useSignUpDraft((s) => s.username);
  const resetDraft = useSignUpDraft((s) => s.reset);
  const signIn = useSession((s) => s.signIn);
  const queryClient = useQueryClient();

  const firstName = name.trim().split(/\s+/)[0] ?? '';
  const check = useSharedValue(0);

  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    check.set(
      withDelay(
        reducedMotion ? 0 : 250,
        withTiming(1, { duration: reducedMotion ? 0 : 450, easing: easing.out }),
      ),
    );
  }, [check, reducedMotion]);

  const checkProps = useAnimatedProps(() => ({
    strokeDashoffset: CHECK_LENGTH * (1 - check.get()),
  }));

  const enter = (delay: number) =>
    reducedMotion
      ? undefined
      : FadeInDown.delay(delay).duration(duration.slow).easing(easing.out);

  const start = () => {
    signIn({ name: name.trim(), username });
    // Sign-up data (incl. the mock recovery phrase) is no longer needed.
    resetDraft();
    queryClient.removeQueries({ queryKey: ['recovery-phrase'] });
  };

  return (
    <View style={[styles.screen, { paddingBottom: Math.max(insets.bottom, scale(32)) }]}>
      {/* No swipe-back: the account already exists. */}
      <Stack.Screen options={{ gestureEnabled: false }} />

      <View style={styles.content}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(duration.slow).easing(easing.out)}
          style={styles.badge}
        >
          <Svg width={CHECK} height={CHECK} viewBox="0 0 32 32" fill="none">
            <AnimatedPath
              d="M8 16.5 L13.5 22 L24 11"
              stroke={colors.success}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={CHECK_LENGTH}
              animatedProps={checkProps}
            />
          </Svg>
        </Animated.View>

        <Animated.View entering={enter(150)} style={styles.text}>
          <Text variant="title2" style={styles.center} accessibilityRole="header">
            {firstName ? `Tudo pronto, ${firstName}!` : 'Tudo pronto!'}
          </Text>
          <Text variant="body" color="textTertiary" style={styles.center}>
            Sua conta Trevio foi criada. Agora você já pode guardar, enviar e receber dólares
            digitais.
          </Text>
        </Animated.View>
      </View>

      <Animated.View entering={enter(300)}>
        <Button title="Começar" onPress={start} />
      </Animated.View>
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
    backgroundColor: colors.successSurface,
    borderWidth: 2,
    borderColor: colors.success,
  },
  text: {
    gap: spacing.xs,
    alignItems: 'center',
    paddingHorizontal: spacing.md,
  },
  center: {
    textAlign: 'center',
  },
});
