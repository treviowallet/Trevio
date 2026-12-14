import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Environment } from "../config/env.js";
import { ApiError } from "../plugins/errors.js";

export interface AccountDeletionGateway {
  available(): boolean;
  verifyPassword(email: string, password: string, userId: string): Promise<void>;
  deleteIdentity(userId: string): Promise<void>;
}

export function createAccountDeletionGateway(env: Environment): AccountDeletionGateway {
  const options = {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(5000) }),
    },
  };
  let admin: SupabaseClient | undefined;
  return {
    available: () => Boolean(env.SUPABASE_SECRET_KEY),
    async verifyPassword(email, password, userId) {
      // A separate short-lived SDK client cannot replace the application's session.
      const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, options);
      const result = await client.auth.signInWithPassword({ email, password });
      if (result.error || result.data.user?.id !== userId) {
        if (result.error?.status === 429)
          throw new ApiError(429, "AUTH_RATE_LIMITED", "Too many attempts");
        throw new ApiError(403, "ACCOUNT_PASSWORD_INVALID", "Confirm your current password");
      }
      await client.auth.signOut({ scope: "local" }).catch(() => {});
    },
    async deleteIdentity(userId) {
      if (!env.SUPABASE_SECRET_KEY)
        throw new ApiError(
          503,
          "ACCOUNT_DELETION_UNAVAILABLE",
          "Account deletion is temporarily unavailable",
        );
      admin ??= createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, options);
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error && error.status !== 404) throw new Error("ACCOUNT_PROVIDER_DELETE_FAILED");
    },
  };
}
