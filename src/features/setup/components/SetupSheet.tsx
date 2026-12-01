import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import {
  Button,
  colors,
  PressableScale,
  radius,
  scale,
  Sheet,
  spacing,
  Text,
} from '@/design-system';

import { SETUP_STEPS, type SetupStep, type SetupStepId, useSetupProgress } from '../progress';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Starts a step (from its row or the main button). */
  onStart: (step: SetupStepId) => void;
  onHelp: () => void;
};

const ICON_BOX = scale(72);
const NUMBER = scale(22);

/**
 * "Finalize sua configuração": the setup checklist opened from the Home
 * banner. The next step is highlighted in orange; done steps show a check.
 */
export function SetupSheet({ visible, onClose, onStart, onHelp }: Props) {
  const { done, completed, total, next } = useSetupProgress();
  const remaining = total - completed;

  return (
    <Sheet visible={visible} onClose={onClose} showClose={false} showHandle>
      <View style={styles.header}>
        <View style={styles.iconBox}>
          <Image
            source={require('@/assets/icons/cardholder.svg')}
            style={styles.icon}
            tintColor={colors.textAction}
          />
        </View>
        <View style={styles.headerTexts}>
          <Text variant="title3" accessibilityRole="header" style={styles.center}>
            Finalize sua configuração
          </Text>
          <Text variant="footnote" color="textTertiary" style={styles.center}>
            {remaining === total
              ? `Complete ${total} etapas simples para aproveitar tudo o que a Trevio oferece`
              : remaining === 1
                ? 'Falta só 1 etapa para você aproveitar tudo o que a Trevio oferece'
                : `Faltam só ${remaining} etapas para você aproveitar tudo o que a Trevio oferece`}
          </Text>
        </View>
      </View>

      <View style={styles.steps}>
        {SETUP_STEPS.map((step, index) => (
          <StepRow
            key={step.id}
            number={index + 1}
            step={step}
            done={done[step.id]}
            isNext={next?.id === step.id}
            onPress={() => onStart(step.id)}
          />
        ))}
      </View>

      <View style={styles.actions}>
        {next && <Button title={next.cta} onPress={() => onStart(next.id)} />}
        <Button title="Preciso de ajuda" variant="secondary" onPress={onHelp} />
      </View>
    </Sheet>
  );
}

function StepRow({
  number,
  step,
  done,
  isNext,
  onPress,
}: {
  number: number;
  step: SetupStep;
  done: boolean;
  isNext: boolean;
  onPress: () => void;
}) {
  return (
    <PressableScale
      haptic={false}
      pressedScale={0.98}
      disabled={done}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Etapa ${number}: ${step.title}. ${done ? 'Concluído' : step.subtitle}`}
      accessibilityState={{ disabled: done }}
      style={[styles.row, isNext && styles.rowNext]}
    >
      <View style={[styles.number, isNext && styles.numberNext, done && styles.numberDone]}>
        <Text
          variant="caption"
          color={isNext ? 'onPrimary' : done ? 'success' : 'textAction'}
          style={styles.numberText}
        >
          {number}
        </Text>
      </View>
      <View style={styles.rowTexts}>
        <Text variant="label" color={isNext ? 'setupNextText' : 'textStrong'}>
          {step.title}
        </Text>
        <Text variant="caption" color={isNext ? 'setupNextText' : 'textRowSecondary'}>
          {done ? 'Concluído' : step.subtitle}
        </Text>
      </View>
      {done && <Image source={require('@/assets/icons/check-success.svg')} style={styles.check} />}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    gap: spacing.lg,
  },
  iconBox: {
    width: ICON_BOX,
    height: ICON_BOX,
    borderRadius: scale(22),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  icon: {
    width: scale(36),
    height: scale(36),
  },
  headerTexts: {
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  center: {
    textAlign: 'center',
  },
  steps: {
    alignSelf: 'stretch',
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
  },
  rowNext: {
    backgroundColor: colors.setupNextSurface,
  },
  number: {
    // Top-aligned with the title line, not centred on the row.
    alignSelf: 'flex-start',
    width: NUMBER,
    height: NUMBER,
    borderRadius: NUMBER / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceIcon,
  },
  numberNext: {
    backgroundColor: colors.setupNextAccent,
  },
  numberDone: {
    backgroundColor: colors.successSurface,
  },
  numberText: {
    lineHeight: NUMBER,
  },
  rowTexts: {
    flex: 1,
    gap: spacing.xxs,
  },
  check: {
    width: scale(20),
    height: scale(20),
  },
  actions: {
    alignSelf: 'stretch',
    gap: spacing.xs,
  },
});
