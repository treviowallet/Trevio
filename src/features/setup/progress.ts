import { create } from 'zustand';

import { useSession } from '@/stores/session';

export type SetupStepId = 'documents' | 'deposit' | 'card';

export type SetupStep = {
  id: SetupStepId;
  title: string;
  subtitle: string;
  /** Main button label while this is the next step. */
  cta: string;
};

/** The steps a new account goes through before it's fully usable, in order. */
export const SETUP_STEPS: readonly SetupStep[] = [
  {
    id: 'documents',
    title: 'Verifique sua identidade',
    subtitle: 'Envie um documento com foto. Leva poucos minutos',
    cta: 'Verificar identidade',
  },
  {
    id: 'deposit',
    title: 'Adicione dinheiro à conta',
    subtitle: 'Deposite via Pix ou receba em cripto',
    cta: 'Adicionar dinheiro',
  },
  {
    id: 'card',
    title: 'Peça seu cartão virtual grátis',
    subtitle: 'Pague em qualquer lugar do mundo com seu saldo',
    cta: 'Pedir meu cartão',
  },
];

type SetupState = {
  done: Record<SetupStepId, boolean>;
  completeStep: (id: SetupStepId) => void;
  /**
   * Closed with the X. Lives in memory only — never persisted — so the
   * banner is back every time the app opens, until every step is done.
   */
  bannerDismissed: boolean;
  dismissBanner: () => void;
};

const initialDone: Record<SetupStepId, boolean> = {
  // MOCK: documents (KYC) and card come from the backend once those flows exist.
  documents: false,
  deposit: false,
  card: false,
};

export const useSetup = create<SetupState>()((set) => ({
  done: initialDone,
  completeStep: (id) => set((s) => (s.done[id] ? s : { done: { ...s.done, [id]: true } })),
  bannerDismissed: false,
  dismissBanner: () => set({ bannerDismissed: true }),
}));

// Progress belongs to the account: another sign-in starts from its own state.
useSession.subscribe((state, previous) => {
  if (state.user !== previous.user) useSetup.setState({ done: initialDone, bannerDismissed: false });
});

/** Steps done / total, and whether the Home should show the banner. */
export function useSetupProgress() {
  const done = useSetup((s) => s.done);
  const dismissed = useSetup((s) => s.bannerDismissed);
  const completed = SETUP_STEPS.filter((step) => done[step.id]).length;
  const total = SETUP_STEPS.length;
  /** The first step not done yet — the one the sheet highlights. */
  const next = SETUP_STEPS.find((step) => !done[step.id]) ?? null;
  return { done, completed, total, next, showBanner: completed < total && !dismissed };
}
