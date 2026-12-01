export type OnboardingSlide = {
  key: string;
  title: string;
  description: string;
};

/** Copy from the "Splash screen onboarding" frames (1–3) in Figma. */
export const ONBOARDING_SLIDES: OnboardingSlide[] = [
  {
    key: 'wallet',
    title: 'Suas stablecoins.\nUm só lugar.',
    description:
      'Guarde, renda e gaste com stablecoins e ativos digitais, tudo em uma carteira segura.',
  },
  {
    key: 'send',
    title: 'Envie dinheiro.\nSem fronteiras.',
    description: 'Envie e receba dinheiro globalmente, de forma simples e rápida.',
  },
  {
    key: 'earn',
    title: 'Gaste, ganhe e faça seu dinheiro render.',
    description: 'Use suas stablecoins, receba recompensas e faça seu saldo crescer.',
  },
];

/** Verbs in the feature list at the top of the onboarding screens. */
export const FEATURES = ['Guarde', 'Renda', 'Gaste', 'Invista', 'Troque'] as const;
export const HIGHLIGHTED_FEATURE: (typeof FEATURES)[number] = 'Gaste';
