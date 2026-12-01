import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import {
  CodeInput,
  type CodeInputStatus,
  duration,
  easing,
  spacing,
  StepLayout,
  Text,
} from '@/design-system';
import { useSendVerificationCode, useVerifyEmailCode } from '@/features/onboarding/queries';
import { useSignUpDraft } from '@/features/onboarding/store';
import { useCountdown } from '@/hooks/useCountdown';

const CODE_LENGTH = 6;
const RESEND_SECONDS = 60;
/** Lets the "Verificado" morph finish before moving on. */
const SUCCESS_HOLD_MS = 1100;

/** Figma: "2. Confirme seu e-mail" (+ "reenviar done"). Code is mocked — see api.ts. */
export default function VerifyEmailScreen() {
  const email = useSignUpDraft((s) => s.email.trim());
  const alreadyVerified = useSignUpDraft((s) => s.emailVerified);
  const setEmailVerified = useSignUpDraft((s) => s.setEmailVerified);

  const [code, setCode] = useState('');
  const [status, setStatus] = useState<CodeInputStatus>(alreadyVerified ? 'success' : 'idle');

  const verify = useVerifyEmailCode();
  const resend = useSendVerificationCode();
  const countdown = useCountdown(RESEND_SECONDS);

  const navTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(navTimer.current), []);

  const submit = (value: string) => {
    if (value.length !== CODE_LENGTH || status === 'verifying') return;
    setStatus('verifying');
    verify.mutate(
      { email, code: value },
      {
        onSuccess: (ok) => {
          if (ok) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setStatus('success');
            setEmailVerified(true);
            // Replace, not push: going back from "name" returns to the e-mail
            // step instead of this one (which has nothing left to do).
            navTimer.current = setTimeout(
              () => router.replace('/onboarding/name'),
              SUCCESS_HOLD_MS,
            );
          } else {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            setStatus('error');
          }
        },
        onError: () => setStatus('error'),
      },
    );
  };

  const handleChange = (next: string) => {
    setCode(next);
    // The component clears the boxes itself after an error; only typing resets it.
    if (status === 'error' && next) setStatus('idle');
  };

  const handleResend = () => {
    if (!countdown.done || resend.isPending) return;
    resend.mutate(email, { onSuccess: countdown.restart });
  };

  const fade = {
    entering: FadeIn.duration(duration.base).easing(easing.out),
    exiting: FadeOut.duration(duration.fast),
  };

  return (
    <StepLayout
      title="Confirme seu e-mail"
      subtitle={
        <Text variant="body" color="textTertiary">
          Enviamos um código de 6 dígitos para{' '}
          <Text variant="body" color="textPrimary">
            {email}.
          </Text>{' '}
          Digite-o abaixo para continuar
        </Text>
      }
    >
      {/* No button: the code is checked as soon as the 6th digit is typed. */}
      <View style={styles.codeSection}>
        <CodeInput
          value={code}
          onChangeText={handleChange}
          onComplete={submit}
          length={CODE_LENGTH}
          status={status}
          autoFocus={!alreadyVerified}
        />

        <View style={styles.message}>
          {status === 'error' ? (
            <Animated.View key="error" {...fade}>
              <Text variant="caption" color="danger" style={styles.center}>
                Código inválido. Verifique e tente novamente.
              </Text>
            </Animated.View>
          ) : status === 'success' ? (
            <Animated.View key="success" {...fade}>
              <Text variant="caption" color="success" style={styles.center}>
                E-mail confirmado
              </Text>
            </Animated.View>
          ) : (
            <Animated.View key="resend" {...fade}>
              <Text variant="caption" color="textTertiary" style={styles.center}>
                Não recebeu o código?{' '}
                {countdown.done ? (
                  <Text
                    variant="caption"
                    color="textLink"
                    onPress={handleResend}
                    accessibilityRole="button"
                    suppressHighlighting
                  >
                    Reenviar
                  </Text>
                ) : (
                  <Text variant="caption" color="textLink">
                    Reenviar em ({countdown.remaining}s)
                  </Text>
                )}
              </Text>
            </Animated.View>
          )}
        </View>
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  codeSection: {
    gap: spacing.lg,
  },
  message: {
    minHeight: 16,
    alignItems: 'center',
  },
  center: {
    textAlign: 'center',
  },
});
