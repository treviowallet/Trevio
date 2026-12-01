import { Stack } from 'expo-router';

import { colors } from '@/design-system';

/**
 * Signed-out flow at /onboarding. "/" belongs to the signed-in (app) group;
 * when the root guard hides one side, Expo Router redirects to the other.
 */
export default function OnboardingLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
