import { Stack } from 'expo-router';

import { colors } from '@/design-system';

/** Buying a market coin with a balance: amount → review → processing → success. */
export default function BuyLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
