import { router } from 'expo-router';
import { Alert, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, colors, scale, screenGutter, spacing } from '@/design-system';
import { FeatureList } from '@/features/onboarding/components/FeatureList';
import { WelcomeCarousel } from '@/features/onboarding/components/WelcomeCarousel';

/** Figma: "1–3. Splash screen onboarding". Top offset is 113pt on a 44pt-inset device. */
const TOP_OFFSET = scale(69);
const MIN_BOTTOM = scale(32);

export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.screen,
        {
          paddingTop: insets.top + TOP_OFFSET,
          paddingBottom: Math.max(insets.bottom, MIN_BOTTOM),
        },
      ]}
    >
      <FeatureList />

      <View style={styles.footer}>
        <WelcomeCarousel />
        <View style={styles.actions}>
          <Button title="Comece agora" onPress={() => router.push('/onboarding/sign-up')} />
          <Button
            title="Eu já tenho uma conta"
            variant="secondary"
            // TODO: login flow is not designed yet.
            onPress={() => Alert.alert('Em breve', 'O fluxo de login ainda não foi desenhado.')}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: screenGutter,
    backgroundColor: colors.background,
  },
  footer: {
    gap: spacing.xl,
  },
  actions: {
    gap: spacing.xs,
  },
});
