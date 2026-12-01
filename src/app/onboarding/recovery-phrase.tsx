import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import {
  Button,
  colors,
  CopyIcon,
  PillButton,
  scale,
  spacing,
  StepLayout,
} from '@/design-system';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { RecoveryPhraseGrid } from '@/features/onboarding/components/RecoveryPhraseGrid';
import { useRecoveryPhrase } from '@/features/onboarding/queries';
import { STEP_PROGRESS } from '@/features/onboarding/validation';

const SCREEN_CAPTURE_KEY = 'recovery-phrase';

/** Screen-capture blocking exists only on iOS/Android. */
function setScreenCaptureBlocked(blocked: boolean) {
  if (Platform.OS === 'web') return;
  const op = blocked
    ? ScreenCapture.preventScreenCaptureAsync(SCREEN_CAPTURE_KEY)
    : ScreenCapture.allowScreenCaptureAsync(SCREEN_CAPTURE_KEY);
  op.catch(() => {});
}

/** Figma: "5. Frase de recuperação" (hidden / showed). Phrase is mocked — see api.ts. */
export default function RecoveryPhraseScreen() {
  const { data: words, isPending } = useRecoveryPhrase();
  const [revealed, setRevealed] = useState(false);
  const [hasRevealed, setHasRevealed] = useState(false);

  // Block screenshots / screen recording while the words are visible.
  useEffect(() => {
    setScreenCaptureBlocked(revealed);
  }, [revealed]);

  useEffect(() => () => setScreenCaptureBlocked(false), []);

  const toggleReveal = () => {
    setRevealed((v) => !v);
    setHasRevealed(true);
  };

  const { copy: copyText, isCopied } = useCopyFeedback();
  const copy = () => words && copyText(words.join(' '));

  return (
    <StepLayout
      title="Frase de recuperação"
      subtitle="Essas 12 palavras permitem recuperar sua carteira caso você perca o acesso ao celular."
      progress={STEP_PROGRESS.recoveryPhrase}
      footer={
        <Button
          title="Continuar"
          // The user must look at the words at least once before moving on.
          disabled={!hasRevealed}
          onPress={() => router.push('/onboarding/pin')}
        />
      }
    >
      <View style={styles.section}>
        {isPending || !words ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.textPlaceholder} />
          </View>
        ) : (
          <RecoveryPhraseGrid words={words} revealed={revealed} onReveal={toggleReveal} />
        )}

        <View style={styles.actions}>
          <PillButton
            label="Copiar"
            icon={
              <CopyIcon
                copied={isCopied()}
                size={scale(18)}
                source={require('@/assets/icons/copy.svg')}
              />
            }
            success={isCopied()}
            successLabel="Copiado"
            onPress={copy}
            disabled={!words}
          />
          <PillButton
            label={revealed ? 'Esconder' : 'Visualizar'}
            icon={
              <Image
                source={
                  revealed
                    ? require('@/assets/icons/eye-slash.svg')
                    : require('@/assets/icons/eye.svg')
                }
                style={styles.icon}
              />
            }
            onPress={toggleReveal}
            disabled={!words}
          />
        </View>
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.md,
  },
  loading: {
    height: scale(368),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: scale(16),
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  icon: {
    width: scale(18),
    height: scale(18),
  },
});
