import { create } from 'zustand';

export type SessionStatus = 'unauthenticated' | 'authenticated';

export type SessionUser = {
  name: string;
  username: string;
};

type SessionState = {
  status: SessionStatus;
  user: SessionUser | null;
  signIn: (user: SessionUser) => void;
  signOut: () => void;
};

/**
 * Client-side session state. Drives the route guards in `src/app/_layout.tsx`.
 * Tokens will live in expo-secure-store once the real API exists — never here.
 */
export const useSession = create<SessionState>()((set) => ({
  status: 'unauthenticated',
  user: null,
  signIn: (user) => set({ status: 'authenticated', user }),
  signOut: () => set({ status: 'unauthenticated', user: null }),
}));

export function useFirstName(): string {
  return useSession((s) => s.user?.name.trim().split(/\s+/)[0] ?? '');
}
