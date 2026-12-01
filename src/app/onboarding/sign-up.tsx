import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import {
  Button,
  duration,
  easing,
  OptionButton,
  scale,
  spacing,
  StepLayout,
  Text,
  TextField,
} from '@/design-system';
import { useSendVerificationCode } from '@/features/onboarding/queries';
import { useSignUpDraft } from '@/features/onboarding/store';
import { isValidEmail } from '@/features/onboarding/validation';

/** Figma: "1. Crie sua conta" (+ "filled"). */
export default function SignUpScreen() {
  const email = useSignUpDraft((s) => s.email);
  const setEmail = useSignUpDraft((s) => s.setEmail);
  const emailVerified = useSignUpDraft((s) => s.emailVerified);
  const sendCode = useSendVerificationCode();

  const hasEmail = email.length > 0;
  const canContinue = isValidEmail(email);

  const notYet = (what: string) => Alert.alert('Em breve', `${what} ainda não está disponível.`);

  const handleContinue = () => {
    if (!canContinue || sendCode.isPending) return;
    // Came back with the same, already confirmed e-mail: no new code needed.
    // (Editing the e-mail clears the confirmation.)
    if (emailVerified) {
      router.push('/onboarding/name');
      return;
    }
    sendCode.mutate(email.trim(), {
      onSuccess: () => router.push('/onboarding/verify-email'),
      onError: () => Alert.alert('Erro', 'Não foi possível enviar o código. Tente novamente.'),
    });
  };

  return (
    <StepLayout
      title="Crie sua conta"
      subtitle={
        <Text variant="label" color="textTertiary">
          Escolha como deseja se cadastrar
        </Text>
      }
      footer={
        hasEmail && (
          <Animated.View
            entering={FadeIn.duration(duration.base).easing(easing.out)}
            exiting={FadeOut.duration(duration.fast)}
          >
            <Button
              title="Continuar"
              disabled={!canContinue}
              loading={sendCode.isPending}
              onPress={handleContinue}
            />
          </Animated.View>
        )
      }
    >
      <View style={styles.options}>
        <TextField
          value={email}
          onChangeText={setEmail}
          placeholder="Continuar com e-mail"
          accessibilityLabel="E-mail"
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          onSubmitEditing={handleContinue}
          renderIcon={({ filled }) => (
            <Image
              source={
                filled
                  ? require('@/assets/icons/mail-filled.svg')
                  : require('@/assets/icons/mail.svg')
              }
              style={styles.mailIcon}
            />
          )}
        />
        <OptionButton
          label="Continuar com Apple"
          icon={<Image source={require('@/assets/icons/apple.svg')} style={styles.appleIcon} />}
          onPress={() => notYet('O cadastro com Apple')}
        />
        <OptionButton
          label="Continuar com Google"
          icon={<Image source={require('@/assets/icons/google.png')} style={styles.googleIcon} />}
          onPress={() => notYet('O cadastro com Google')}
        />
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  options: {
    gap: spacing.xs,
  },
  mailIcon: {
    width: scale(18),
    height: scale(18),
  },
  appleIcon: {
    width: scale(16),
    height: scale(19),
  },
  googleIcon: {
    width: scale(20),
    height: scale(20),
  },
});
