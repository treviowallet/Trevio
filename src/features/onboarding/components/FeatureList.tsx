import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeInLeft } from 'react-native-reanimated';

import {
  colors,
  duration,
  easing,
  radius,
  scale,
  spacing,
  Text,
  typography,
} from '@/design-system';

import { FEATURES, HIGHLIGHTED_FEATURE } from '../slides';

const BADGE_SIZE = Math.round(typography.display.lineHeight);

/** "Guarde / Renda / Gaste / Invista / Troque" list with the highlighted verb. */
export function FeatureList() {
  return (
    <View
      style={styles.list}
      accessible
      accessibilityLabel={`Com a Trevio você pode: ${FEATURES.join(', ')}`}
    >
      {FEATURES.map((feature, i) => {
        const highlighted = feature === HIGHLIGHTED_FEATURE;
        return (
          <Animated.View
            key={feature}
            entering={FadeInLeft.delay(60 * i).duration(duration.slow).easing(easing.out)}
            style={styles.row}
          >
            {highlighted && (
              <View style={styles.badge}>
                <Image
                  source={require('@/assets/icons/cardholder.svg')}
                  style={styles.badgeIcon}
                />
              </View>
            )}
            <Text variant="display" color={highlighted ? 'textPrimary' : 'textDisabled'}>
              {feature}
            </Text>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  badge: {
    width: BADGE_SIZE,
    height: BADGE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  badgeIcon: {
    width: scale(22),
    height: scale(22),
  },
});
