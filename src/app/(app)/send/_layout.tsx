import { Stack } from 'expo-router';

import { colors } from '@/design-system';

/** Send flow: source account → recipient → review recipient → (amount, review, PIN…). */
export default function SendLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
