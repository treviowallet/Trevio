import { router } from 'expo-router';

import { PinConfirm } from '@/features/send/components/PinConfirm';

// Module-level, so it stays the same function across renders.
const goToProcessing = () => router.replace('/buy/processing');

/** Confirms a coin purchase with the PIN (or Face ID / Touch ID), as in the send flow. */
export default function BuyPinScreen() {
  return <PinConfirm biometricReason="Confirmar compra" onConfirm={goToProcessing} />;
}
