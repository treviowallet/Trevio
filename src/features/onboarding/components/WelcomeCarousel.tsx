import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useDerivedValue,
  useSharedValue,
} from 'react-native-reanimated';

import { PageIndicator, screenGutter, spacing, Text } from '@/design-system';

import { ONBOARDING_SLIDES, type OnboardingSlide } from '../slides';

/**
 * Swipeable headline + description. Spans the full screen width (bleeding past
 * the screen gutter) so the swipe gesture works edge to edge.
 */
export function WelcomeCarousel() {
  const { width } = useWindowDimensions();
  const scrollX = useSharedValue(0);
  const progress = useDerivedValue(() => (width > 0 ? scrollX.get() / width : 0));

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollX.set(e.contentOffset.x);
  });

  return (
    <View style={styles.container}>
      <View style={styles.indicator}>
        <PageIndicator count={ONBOARDING_SLIDES.length} progress={progress} />
      </View>
      <Animated.FlatList
        data={ONBOARDING_SLIDES}
        keyExtractor={(s) => s.key}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={{ width, marginHorizontal: -screenGutter }}
        renderItem={({ item }) => <Slide slide={item} width={width} />}
      />
    </View>
  );
}

function Slide({ slide, width }: { slide: OnboardingSlide; width: number }) {
  return (
    <View style={[styles.slide, { width }]}>
      <Text variant="title1" accessibilityRole="header">
        {slide.title}
      </Text>
      <Text variant="body" color="textSecondary">
        {slide.description}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  indicator: {
    flexDirection: 'row',
  },
  slide: {
    gap: spacing.md,
    paddingHorizontal: screenGutter,
  },
});
