import { StyleSheet, View } from 'react-native';

import { colors, screenGutter, spacing, Text } from '@/design-system';

/** Placeholder for tabs that are designed later. */
export function ComingSoonScreen({ title }: { title: string }) {
  return (
    <View style={styles.screen}>
      <Text variant="title2" accessibilityRole="header">
        {title}
      </Text>
      <Text variant="body" color="textTertiary">
        Em breve
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: screenGutter,
    backgroundColor: colors.canvas,
  },
});
