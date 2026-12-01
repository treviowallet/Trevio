import { create } from 'zustand';

/** Data collected across the sign-up steps before the account is created. */
type SignUpDraft = {
  email: string;
  emailVerified: boolean;
  name: string;
  username: string;
  setEmail: (email: string) => void;
  setEmailVerified: (verified: boolean) => void;
  setName: (name: string) => void;
  setUsername: (username: string) => void;
  reset: () => void;
};

const initial = { email: '', emailVerified: false, name: '', username: '' };

export const useSignUpDraft = create<SignUpDraft>()((set) => ({
  ...initial,
  // Changing the e-mail invalidates a previous verification.
  setEmail: (email) => set({ email, emailVerified: false }),
  setEmailVerified: (emailVerified) => set({ emailVerified }),
  setName: (name) => set({ name }),
  setUsername: (username) => set({ username }),
  reset: () => set(initial),
}));
