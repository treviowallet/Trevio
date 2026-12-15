import * as Haptics from 'expo-haptics';
import { StyleSheet, View } from 'react-native';

import { colors, PressableScale, scale, spacing, Text, type ColorToken } from '@/design-system';

export type DetailTab = 'market' | 'about' | 'safety';

type Props = {
  value: DetailTab;
  onChange: (tab: DetailTab) => void;
  /** Status dot before "Segurança" (score color); hidden when unknown. */
  safetyDot?: ColorToken | null;
};

const TABS: { value: DetailTab; label: string }[] = [
  { value: 'market', label: 'Visão geral' },
  { value: 'about', label: 'Sobre' },
  { value: 'safety', label: 'Segurança' },
];

const DOT = scale(6);

/** Reference text tabs: the active one in black, the others in gray. */
export function DetailTabs({ value, onChange, safetyDot }: Props) {
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const selected = tab.value === value;
        return (
          <PressableScale
            key={tab.value}
            haptic={false}
            pressedScale={0.96}
            hitSlop={spacing.xs}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.label}
            onPress={() => {
              if (selected) return;
              void Haptics.selectionAsync();
              onChange(tab.value);
            }}
            style={styles.tab}
          >
            {tab.value === 'safety' && safetyDot && (
              <View style={[styles.dot, { backgroundColor: colors[safetyDot] }]} />
            )}
            <Text variant="label" color={selected ? 'textPrimary' : 'textTabInactive'}>
              {tab.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs + 2,
    paddingVertical: spacing.xxs,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
  },
});
