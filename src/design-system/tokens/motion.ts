import { Easing } from 'react-native-reanimated';

/**
 * Motion tokens. The product direction is calm, smooth motion with no
 * overshoot — so no springs: everything uses timing curves that decelerate
 * into place (ease-out), like iOS system transitions.
 */
export const duration = {
  fast: 120,
  base: 220,
  slow: 380,
} as const;

export const easing = {
  /** Decelerate into place — entrances, value changes. */
  out: Easing.out(Easing.cubic),
  /** Symmetric — state toggles such as press in/out. */
  inOut: Easing.inOut(Easing.quad),
} as const;
