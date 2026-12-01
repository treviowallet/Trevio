import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import {
  colors,
  duration,
  easing,
  PressableScale,
  radius,
  scale,
  spacing,
  Text,
} from '@/design-system';

import { DarkGlass } from './DarkGlass';
import { SCAN_BUTTON, type ScanMenuProps } from './ScanMenu.types';

/**
 * Android / web fallback for the native iOS menu (ScanMenu.ios.tsx): a small
 * popover above the "⋯" button with the same three actions.
 */
export function ScanMenu({ torchOn, onHelp, onScanPhoto, onToggleTorch }: ScanMenuProps) {
  const [open, setOpen] = useState(false);
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <View>
      {open && (
        <Animated.View
          entering={FadeIn.duration(duration.fast).easing(easing.out)}
          exiting={FadeOut.duration(duration.fast)}
          style={styles.popover}
        >
          <Item label="O que posso escanear?" onPress={run(onHelp)} />
          <Item label="Escanear de uma foto" onPress={run(onScanPhoto)} />
          <Item label={torchOn ? 'Desligar lanterna' : 'Lanterna'} onPress={run(onToggleTorch)} />
        </Animated.View>
      )}
      <PressableScale
        accessibilityLabel="Mais opções"
        pressedScale={0.92}
        onPress={() => setOpen((o) => !o)}
      >
        <DarkGlass>
          <View style={styles.dots}>
            <View style={styles.dot} />
            <View style={styles.dot} />
            <View style={styles.dot} />
          </View>
        </DarkGlass>
      </PressableScale>
    </View>
  );
}

function Item({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.item}>
      <Text variant="label" color="textStrong">
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dots: {
    flexDirection: 'row',
    gap: 3,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.onPrimary,
  },
  popover: {
    position: 'absolute',
    right: 0,
    bottom: SCAN_BUTTON + spacing.xs,
    minWidth: scale(220),
    paddingVertical: spacing.xxs,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  item: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
});
