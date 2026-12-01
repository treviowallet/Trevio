import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

export type BiometryKind = 'face' | 'fingerprint';

export type Biometry = {
  kind: BiometryKind;
  /** User-facing name: "Face ID", "Touch ID", "reconhecimento facial"… */
  label: string;
};

/**
 * What this device can use to unlock, or `null` when there is no biometric
 * hardware or nothing is enrolled (then we don't offer it at all).
 */
export async function getAvailableBiometry(): Promise<Biometry | null> {
  try {
    const [hasHardware, isEnrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    if (!hasHardware || !isEnrolled) return null;

    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    const ios = Platform.OS === 'ios';
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      return { kind: 'face', label: ios ? 'Face ID' : 'reconhecimento facial' };
    }
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      return { kind: 'fingerprint', label: ios ? 'Touch ID' : 'impressão digital' };
    }
    return null;
  } catch {
    return null;
  }
}

export type BiometricResult = 'success' | 'cancelled' | 'failed';

/** Shows the system biometric prompt (falls back to the device passcode). */
export async function authenticateWithBiometrics(promptMessage: string): Promise<BiometricResult> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancelar',
      fallbackLabel: 'Usar código do iPhone',
    });
    if (result.success) return 'success';
    return result.error === 'user_cancel' ||
      result.error === 'system_cancel' ||
      result.error === 'app_cancel'
      ? 'cancelled'
      : 'failed';
  } catch {
    return 'failed';
  }
}
