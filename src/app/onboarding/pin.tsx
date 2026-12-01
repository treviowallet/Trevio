import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  colors,
  duration,
  easing,
  NumberPad,
  PinDots,
  scale,
  spacing,
  StepLayout,
  Text,
} from '@/design-system';
import { useCreateAccount } from '@/features/onboarding/queries';
import { useSignUpDraft } from '@/features/onboarding/store';
import { isWeakPin, STEP_PROGRESS } from '@/features/onboarding/validation';

const PIN_LENGTH = 4;
/** No "Continuar" button: the PIN submits itself on the 4th digit. */
const SUBMIT_DELAY_MS = 220;

type Stage = 'create' | 'confirm';

const COPY: Record<Stage, { title: string; subtitle: string }> = {
  create: {
    title: 'Crie seu PIN de segurança',
    subtitle: 'Defina um código de 4 dígitos para confirmar suas transações.',
  },
  // Not in Figma: confirmation step, standard for financial apps.
  confirm: {
    title: 'Confirme seu PIN',
    subtitle: 'Digite o mesmo código novamente para confirmar.',
  },
};

/**
 * Figma: "6. Pin" (+ "filled"). The PIN only lives in this screen's state and
 * is sent once to createAccount — it is never put in a store or persisted.
 */
export default function PinScreen() {
  const insets = useSafeAreaInsets();
  const draft = useSignUpDraft();
  const createAccount = useCreateAccount();

  const [stage, setStage] = useState<Stage>('create');
  const [firstPin, setFirstPin] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState(0);

  const fail = (message: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setError(message);
    setErrorKey((k) => k + 1);
    setPin('');
  };

  // Short pause after the 4th digit so its dot visibly fills before we move on.
  const submitTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(submitTimer.current), []);
  const locked = pin.length === PIN_LENGTH || createAccount.isPending;

  const handleDigit = (digit: string) => {
    if (locked) return;
    setError(null);
    const next = pin + digit;
    setPin(next);
    if (next.length === PIN_LENGTH) {
      submitTimer.current = setTimeout(() => submit(next), SUBMIT_DELAY_MS);
    }
  };

  const submit = (pin: string) => {
    if (stage === 'create') {
      if (isWeakPin(pin)) {
        fail('Escolha um PIN mais seguro. Evite sequências ou números repetidos.');
        return;
      }
      setFirstPin(pin);
      setPin('');
      setStage('confirm');
      return;
    }

    if (pin !== firstPin) {
      setStage('create');
      setFirstPin('');
      fail('Os PINs não coincidem. Crie seu PIN novamente.');
      return;
    }

    createAccount.mutate(
      { email: draft.email.trim(), name: draft.name, username: draft.username, pin },
      {
        onSuccess: () => router.replace('/onboarding/biometrics'),
        onError: () => fail('Não foi possível criar sua conta. Tente novamente.'),
      },
    );
  };

  const handleBack = () => {
    if (stage === 'confirm') {
      setStage('create');
      setFirstPin('');
      setPin('');
      setError(null);
    } else {
      router.back();
    }
  };

  const fade = {
    entering: FadeIn.duration(duration.base).easing(easing.out),
    exiting: FadeOut.duration(duration.fast),
  };

  return (
    <StepLayout
      // Re-keyed per stage so the title/subtitle cross-fade.
      title={COPY[stage].title}
      subtitle={
        <Animated.View key={stage} {...fade}>
          <Text variant="body" color="textTertiary">
            {COPY[stage].subtitle}
          </Text>
        </Animated.View>
      }
      progress={STEP_PROGRESS.pin}
      onBack={handleBack}
      fullBleedFooter
      footer={
        <View style={[styles.keyboard, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <NumberPad
            onDigit={handleDigit}
            onBackspace={() => !locked && setPin((p) => p.slice(0, -1))}
            onClear={() => !locked && setPin('')}
            disabled={createAccount.isPending}
          />
        </View>
      }
    >
      <View style={styles.dotsSection}>
        <PinDots length={PIN_LENGTH} filled={pin.length} errorKey={errorKey} />
        <View style={styles.message}>
          {createAccount.isPending && (
            <Animated.View key="creating" {...fade}>
              <ActivityIndicator color={colors.textPlaceholder} />
            </Animated.View>
          )}
          {error && (
            <Animated.View key={error} {...fade}>
              <Text variant="caption" color="danger" style={styles.center}>
                {error}
              </Text>
            </Animated.View>
          )}
        </View>
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  dotsSection: {
    gap: spacing.lg,
  },
  message: {
    minHeight: scale(30),
    paddingHorizontal: spacing.md,
  },
  center: {
    textAlign: 'center',
  },
  keyboard: {
    gap: spacing.md,
    paddingTop: spacing.md,
    paddingHorizontal: scale(7.67),
  },
});
