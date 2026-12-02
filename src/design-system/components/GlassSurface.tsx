import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '../tokens';

const LIQUID_GLASS = isLiquidGlassAvailable();

export type GlassSurfaceProps = {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  /** Reacts to touch (iOS 26 interactive glass). */
  interactive?: boolean;
  /** "subtle": lighter glass for cards sitting in content (default: "regular"). */
  strength?: 'regular' | 'subtle';
  /** "light": stays white even over a dimmed backdrop (e.g. sheet close button). */
  tone?: 'auto' | 'light';
};

/**
 * Floating translucent surface. Uses iOS 26 Liquid Glass when available and
 * falls back to a blur + translucent white fill (matches Figma's
 * rgba(255,255,255,0.44) bars) everywhere else.
 */
export function GlassSurface({
  style,
  children,
  interactive,
  strength = 'regular',
  tone = 'auto',
}: GlassSurfaceProps) {
  const subtle = strength === 'subtle';
  const light = tone === 'light';
  if (LIQUID_GLASS) {
    return (
      <GlassView
        glassEffectStyle={subtle ? 'clear' : 'regular'}
        isInteractive={interactive}
        colorScheme={light ? 'light' : 'auto'}
        tintColor={light ? colors.glassTintLight : undefined}
        style={style}
      >
        {children}
      </GlassView>
    );
  }

  return (
    <View style={[styles.fallback, style]}>
      <BlurView intensity={subtle ? 12 : 30} tint="light" style={StyleSheet.absoluteFill} />
      <View
        style={[
          StyleSheet.absoluteFill,
          light ? styles.fillLight : subtle ? styles.fillSubtle : styles.fill,
        ]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    overflow: 'hidden',
  },
  fill: {
    backgroundColor: colors.glassFill,
  },
  fillSubtle: {
    backgroundColor: colors.glassFillSubtle,
  },
  fillLight: {
    backgroundColor: colors.glassTintLight,
  },
});
