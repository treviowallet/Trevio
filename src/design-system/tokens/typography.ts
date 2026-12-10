import type { TextStyle } from 'react-native';

import { scale } from './scale';

/**
 * Geist is the only typeface in the app. Custom fonts on iOS/Android must be
 * selected by family name per weight — never by `fontWeight`, which would make
 * the OS synthesize a fake bold.
 */
export const fontFamily = {
  regular: 'Geist_400Regular',
  medium: 'Geist_500Medium',
  semibold: 'Geist_600SemiBold',
  bold: 'Geist_700Bold',
} as const;

function textStyle(family: string, size: number, lineHeight: number) {
  return { fontFamily: family, fontSize: scale(size), lineHeight: scale(lineHeight) };
}

/**
 * Type scale extracted from Figma (values at 375pt, scaled to the device).
 * Line heights are 1.2× (headings/labels) or 1.5× (body copy).
 */
export const typography = {
  /** 36 / 43.2 Medium — onboarding feature list */
  display: textStyle(fontFamily.medium, 36, 43.2),
  /** 36 / 43.2 SemiBold — wallet balance */
  balance: textStyle(fontFamily.semibold, 36, 43.2),
  /** 24 / 26.4 SemiBold — asset price on the detail chart card */
  price: textStyle(fontFamily.semibold, 24, 26.4),
  /** 32 / 38.4 SemiBold — onboarding headlines */
  title1: textStyle(fontFamily.semibold, 32, 38.4),
  /** 28 / 33.6 Medium — amount being typed */
  amount: textStyle(fontFamily.medium, 28, 33.6),
  /** 22 / 26.4 SemiBold — top-level page titles ("Transações") */
  title2Strong: textStyle(fontFamily.semibold, 22, 26.4),
  /** 18 / 21.6 Medium — list section headers ("Agosto") */
  sectionTitle: textStyle(fontFamily.medium, 18, 21.6),
  /** 22 / 26.4 Medium — screen titles */
  title2: textStyle(fontFamily.medium, 22, 26.4),
  /** 20 / 24 SemiBold — sheet titles */
  title3: textStyle(fontFamily.semibold, 20, 24),
  /** 16 / 19.2 Medium — card headlines */
  headline: textStyle(fontFamily.medium, 16, 19.2),
  /** 14 / 21 Medium — paragraphs */
  body: textStyle(fontFamily.medium, 14, 21),
  /** 14 / 16.8 Medium — buttons, inputs, single-line labels */
  label: textStyle(fontFamily.medium, 14, 16.8),
  /** 12 / 14.4 Medium — helper and feedback text */
  caption: textStyle(fontFamily.medium, 12, 14.4),
  /** 12 / 18 Medium — multi-line small print */
  footnote: textStyle(fontFamily.medium, 12, 18),
  /** 10 / 12 Medium — legal line under actions */
  micro: textStyle(fontFamily.medium, 10, 12),
} as const satisfies Record<string, TextStyle>;

export type TypographyVariant = keyof typeof typography;
