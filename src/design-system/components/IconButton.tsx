import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import { colors, radius, scale } from '../tokens';
import { PressableScale, type PressableScaleProps } from './PressableScale';

export type IconButtonProps = Omit<PressableScaleProps, 'children'> & {
  /** Required: icon-only buttons need a spoken label. */
  accessibilityLabel: string;
  children: ReactNode;
  size?: number;
};

/** Round 40pt button on a muted fill (Home header actions). */
export function IconButton({ children, size = scale(40), style, ...rest }: IconButtonProps) {
  return (
    <PressableScale
      pressedScale={0.92}
      style={[styles.base, { width: size, height: size }, style]}
      {...rest}
    >
      {children}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.full,
  },
});
