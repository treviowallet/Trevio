import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
  useFonts,
} from '@expo-google-fonts/geist';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { colors, ToastHost } from '@/design-system';
import { queryClient } from '@/lib/query/client';
import { restoreSupabaseSession } from '@/lib/supabase/client';
import { useSession } from '@/stores/session';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    Geist_700Bold,
  });
  const ready = fontsLoaded || !!fontError;

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  if (!ready) return null;

  return (
    <KeyboardProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <RootNavigator />
        <ToastHost />
      </QueryClientProvider>
    </KeyboardProvider>
  );
}

/**
 * Route groups are mutually exclusive based on session state: when the status
 * flips, Expo Router swaps the stacks — no manual redirects anywhere.
 */
function RootNavigator() {
  const isAuthenticated = useSession((s) => s.status === 'authenticated');
  const hydrated = useSession((s) => s.hydrated);
  const signIn = useSession((s) => s.signIn);
  const signOut = useSession((s) => s.signOut);
  const setHydrated = useSession((s) => s.setHydrated);

  useEffect(
    () =>
      restoreSupabaseSession((session) => {
        if (session) {
          const email = session.user.email ?? '';
          const name = String(session.user.user_metadata?.full_name ?? email.split('@')[0] ?? '');
          signIn({ id: session.user.id, email, name, username: email }, session.access_token);
        } else {
          signOut();
        }
        setHydrated();
      }),
    [setHydrated, signIn, signOut],
  );

  if (!hydrated) return null;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Protected guard={!isAuthenticated}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={isAuthenticated}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
    </Stack>
  );
}
