import { router } from 'expo-router';

import { PinConfirm } from '@/features/send/components/PinConfirm';

// Module-level, so it stays the same function across renders.
const goToProcessing = () => router.replace('/send/processing');

/** Figma "6. Pin": confirms the transfer. */
export default function SendPinScreen() {
  return <PinConfirm biometricReason="Confirmar envio" onConfirm={goToProcessing} />;
}
