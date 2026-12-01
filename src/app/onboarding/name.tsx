import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import {
  Button,
  scale,
  StepLayout,
  TextField,
} from '@/design-system';
import { useSignUpDraft } from '@/features/onboarding/store';
import { isValidName, STEP_PROGRESS } from '@/features/onboarding/validation';

/** Figma: "3. Insira o seu nome" (+ "filled"). */
export default function NameScreen() {
  const name = useSignUpDraft((s) => s.name);
  const setName = useSignUpDraft((s) => s.setName);
  const canContinue = isValidName(name);

  const handleContinue = () => {
    if (!canContinue) return;
    setName(name.trim());
    router.push('/onboarding/username');
  };

  return (
    <StepLayout
      title="Qual é o seu nome?"
      subtitle="Digite seu nome abaixo para continuar"
      progress={STEP_PROGRESS.name}
      footer={<Button title="Continuar" disabled={!canContinue} onPress={handleContinue} />}
    >
      <TextField
        value={name}
        onChangeText={setName}
        placeholder="Digite seu nome"
        accessibilityLabel="Nome"
        textContentType="name"
        autoComplete="name"
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="next"
        autoFocus
        onSubmitEditing={handleContinue}
        renderIcon={({ filled }) => (
          <Image
            source={
              filled
                ? require('@/assets/icons/id-card-filled.svg')
                : require('@/assets/icons/id-card.svg')
            }
            style={styles.icon}
          />
        )}
      />
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  icon: {
    width: scale(20),
    height: scale(20),
  },
});
