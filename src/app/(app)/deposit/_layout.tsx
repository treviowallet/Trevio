import { Stack } from 'expo-router';

import { colors } from '@/design-system';

/** Pix purchase flow: asset → amount → review → (QR code sheet on the Home). */
export default function DepositLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
