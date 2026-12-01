import { scale } from './scale';

/** 4pt spacing grid (Figma values, scaled to the device). */
export const spacing = {
  xxs: scale(4),
  xs: scale(8),
  sm: scale(12),
  md: scale(16),
  lg: scale(24),
  xl: scale(32),
} as const;

export const radius = {
  /** Inputs and option rows */
  md: scale(12),
  /** Buttons and icon badges */
  lg: scale(16),
  full: 9999,
} as const;

export const sizes = {
  /** Height of buttons, inputs and option rows */
  control: scale(48),
  /** Apple HIG minimum hit target (absolute, never scaled down) */
  minHitTarget: Math.max(44, scale(44)),
  icon: scale(24),
} as const;

/** Horizontal screen gutter used across all designs. */
export const screenGutter = spacing.md;
