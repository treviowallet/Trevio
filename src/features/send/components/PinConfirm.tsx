import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NumberPad, PinDots, scale, spacing, StepLayout } from '@/design-system';
import { authenticateWithBiometrics } from '@/lib/biometrics';
import { usePreferences } from '@/stores/preferences';

const PIN_LENGTH = 4;
/** Let the 4th dot fill before moving on (same as the sign-up PIN). */
const SUBMIT_DELAY_MS = 220;

type Props = {
  /** Runs once the PIN (or Face ID / Touch ID) confirms. Keep it stable (module-level). */
  onConfirm: () => void;
  /** Reason shown in the system biometric prompt, e.g. "Confirmar envio". */
  biometricReason: string;
};

/**
 * Figma "6. Pin": confirms a money movement (send, coin purchase). With
 * Face ID / Touch ID turned on in onboarding, the system prompt comes first;
 * cancelling it falls back to the PIN.
 *
 * MOCK: any 4 digits are accepted — the sign-up PIN is never stored on the
 * device; the backend will check it when the real API exists.
 */
export function PinConfirm({ onConfirm, biometricReason }: Props) {
  const insets = useSafeAreaInsets();
  const biometricsEnabled = usePreferences((s) => s.biometricsEnabled);
  const [pin, setPin] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!biometricsEnabled) return;
    let alive = true;
    void authenticateWithBiometrics(biometricReason).then((result) => {
      if (alive && result === 'success') onConfirm();
    });
    return () => {
      alive = false;
    };
  }, [biometricsEnabled, biometricReason, onConfirm]);

  const locked = pin.length === PIN_LENGTH;

  const handleDigit = (digit: string) => {
    if (locked) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === PIN_LENGTH) timer.current = setTimeout(onConfirm, SUBMIT_DELAY_MS);
  };

  return (
    <StepLayout
      title="Digite seu PIN de 4 dígitos"
      subtitle="Use o mesmo PIN de 4 dígitos utilizado no cadastro."
      fullBleedFooter
      footer={
        <View style={[styles.keyboard, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <NumberPad
            onDigit={handleDigit}
            onBackspace={() => !locked && setPin((p) => p.slice(0, -1))}
            onClear={() => !locked && setPin('')}
          />
        </View>
      }
    >
      <View style={styles.dots}>
        <PinDots length={PIN_LENGTH} filled={pin.length} />
      </View>
    </StepLayout>
  );
}

const styles = StyleSheet.create({
  dots: {
    paddingTop: spacing.xs,
  },
  keyboard: {
    paddingTop: spacing.md,
    paddingHorizontal: scale(7.67),
  },
});
