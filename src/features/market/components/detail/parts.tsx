import { Image, type ImageSource } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius, scale, spacing, Text } from '@/design-system';

/** Gray rounded card used across the detail tabs (Trevio surface). */
export function DetailCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Small gray pill: "24h", "Sem dados". */
export function MutedPill({ label }: { label: string }) {
  return (
    <View style={styles.pill}>
      <Text variant="micro" color="textRowSecondary">
        {label}
      </Text>
    </View>
  );
}

export const ICON = scale(16);
/** Stat-row icon (Figma: 20pt Phosphor glyph in #7D7D7D). */
const ROW_ICON = scale(20);

type InfoRowProps = {
  icon?: ImageSource | number;
  label: string;
  /** Right side: a value string or a custom element. */
  value: ReactNode;
  trailing?: ReactNode;
};

/** Figma stat row (44pt): gray icon + gray label on the left, dark value on the right. */
export function InfoRow({ icon, label, value, trailing }: InfoRowProps) {
  return (
    <View style={styles.row} accessible accessibilityLabel={typeof value === 'string' ? `${label}: ${value}` : label}>
      <View style={styles.rowLeft}>
        {icon !== undefined && (
          <Image source={icon} tintColor={colors.textRowSecondary} style={styles.icon} />
        )}
        <Text variant="label" color="textRowSecondary" numberOfLines={1} style={styles.rowLabel}>
          {label}
        </Text>
        {trailing}
      </View>
      {typeof value === 'string' ? (
        <Text variant="label" color="textStrong" numberOfLines={1}>
          {value}
        </Text>
      ) : (
        value
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
  },
  pill: {
    height: scale(20),
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    backgroundColor: colors.surfaceSelected,
    borderRadius: radius.full,
  },
  row: {
    minHeight: scale(44),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
  },
  rowLabel: {
    flexShrink: 1,
  },
  icon: {
    width: ROW_ICON,
    height: ROW_ICON,
  },
});
