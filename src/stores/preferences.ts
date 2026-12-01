import { create } from 'zustand';

import type { AccountCurrency } from '@/features/accounts/currencies';

type PreferencesState = {
  /** Masks balances and amounts on the Home ("eye" toggle). */
  hideBalance: boolean;
  toggleHideBalance: () => void;
  /** Confirm transactions with Face ID / Touch ID (opt-in during onboarding). */
  biometricsEnabled: boolean;
  setBiometricsEnabled: (enabled: boolean) => void;
  /** Currency account shown in the Home balance (flag pill). */
  accountCurrency: AccountCurrency;
  setAccountCurrency: (currency: AccountCurrency) => void;
};

// TODO: persist (MMKV/AsyncStorage) once we move to a development build.
export const usePreferences = create<PreferencesState>()((set) => ({
  hideBalance: false,
  toggleHideBalance: () => set((s) => ({ hideBalance: !s.hideBalance })),
  biometricsEnabled: false,
  setBiometricsEnabled: (enabled) => set({ biometricsEnabled: enabled }),
  accountCurrency: 'USD',
  setAccountCurrency: (currency) => set({ accountCurrency: currency }),
}));
