import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import {
  Button,
  scale,
  spacing,
  StepLayout,
  Text,
  TextField,
} from '@/design-system';
import { useUsernameAvailability } from '@/features/onboarding/queries';
import { useSignUpDraft } from '@/features/onboarding/store';
import { normalizeUsername, STEP_PROGRESS } from '@/features/onboarding/validation';

/** Figma: "4. Usuário" (+ "filled"). Availability is mocked — see api.ts. */
export default function UsernameScreen() {
  const username = useSignUpDraft((s) => s.username);
  const setUsername = useSignUpDraft((s) => s.setUsername);
  const { isAvailable, isTaken } = useUsernameAvailability(username);

  const goNext = () => router.push('/onboarding/recovery-phrase');

  return (
    <StepLayout
      title="Escolha seu usuário"
      subtitle="Crie seu usuário e receba transferências sem compartilhar o endereço da carteira"
      progress={STEP_PROGRESS.username}
      headerAction={{ label: 'Pular', onPress: goNext }}
      footer={<Button title="Continuar" disabled={!isAvailable} onPress={goNext} />}
    >
      <View style={styles.field}>
        <TextField
          value={username}
          onChangeText={(v) => setUsername(normalizeUsername(v))}
          placeholder="Escolha seu nome de usuário"
          accessibilityLabel="Nome de usuário"
          textContentType="username"
          autoComplete="username-new"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          autoFocus
          onSubmitEditing={() => isAvailable && goNext()}
          renderIcon={({ filled }) => (
            <Image
              source={
                filled ? require('@/assets/icons/at-filled.svg') : require('@/assets/icons/at.svg')
              }
              style={styles.icon}
            />
          )}
        />

        {isAvailable && (
          <Animated.View entering={FadeIn} exiting={FadeOut}>
            <Text variant="caption" color="success">
              Boa escolha! Esse usuário está disponível.
            </Text>
          </Animated.View>
        )}
        {isTaken && (
          <Animated.View entering={FadeIn} exiting={FadeOut}>
            <Text variant="caption" color="danger">
              Esse usuário já está em uso. Tente outro.
            </Text>
          </Animated.View>
        )}
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: spacing.xs,
  },
  icon: {
    width: scale(20),
    height: scale(20),
  },
});
