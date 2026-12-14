import { create } from 'zustand';

export type SessionStatus = 'unauthenticated' | 'authenticated';

export type SessionUser = {
  id?: string;
  email?: string;
  name: string;
  username: string;
};

type SessionState = {
  status: SessionStatus;
  user: SessionUser | null;
  accessToken: string | null;
  hydrated: boolean;
  signIn: (user: SessionUser, accessToken?: string | null) => void;
  setAccessToken: (accessToken: string | null) => void;
  setHydrated: () => void;
  signOut: () => void;
};

/**
 * In-memory auth snapshot for route guards and API calls. Supabase persists the
 * actual token using SecureStore; this store is intentionally not persisted.
 */
export const useSession = create<SessionState>()((set) => ({
  status: 'unauthenticated',
  user: null,
  accessToken: null,
  hydrated: false,
  // Reuse the previous user object when the identity is unchanged so token refresh
  // events do not look like a new account to the demo stores subscribed below.
  signIn: (user, accessToken = null) =>
    set((state) => ({
      status: 'authenticated',
      user: state.user?.id && user.id && state.user.id === user.id ? state.user : user,
      accessToken,
    })),
  setAccessToken: (accessToken) => set({ accessToken }),
  setHydrated: () => set({ hydrated: true }),
  signOut: () => set({ status: 'unauthenticated', user: null, accessToken: null }),
}));

export function useFirstName(): string {
  return useSession((s) => s.user?.name.trim().split(/\s+/)[0] ?? '');
}
