import { Dimensions, PixelRatio } from 'react-native';

/** Width of the frames in the Figma file. */
export const DESIGN_WIDTH = 375;

/**
 * The designs are drawn at 375pt, but most current iPhones are 393–440pt wide.
 * Without scaling, a Pro Max shows every element ~17% smaller relative to the
 * screen than the mockup. All dimension tokens go through `scale()` so the
 * layout keeps the Figma proportions on any device.
 *
 * The factor is clamped so very small/large screens don't distort, and it is
 * computed once: the app is portrait-only, so the width never changes.
 */
const MIN_FACTOR = 0.9;
const MAX_FACTOR = 1.2;

const { width } = Dimensions.get('window');
export const scaleFactor = Math.min(Math.max(width / DESIGN_WIDTH, MIN_FACTOR), MAX_FACTOR);

/** Converts a Figma value (pt at 375 wide) to the current device, pixel-aligned. */
export function scale(value: number): number {
  return PixelRatio.roundToNearestPixel(value * scaleFactor);
}
