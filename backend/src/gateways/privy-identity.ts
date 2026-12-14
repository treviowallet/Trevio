import { z } from "zod";
import type { Environment } from "../config/env.js";
import { ApiError } from "../plugins/errors.js";

export const privyUserIdSchema = z.string().regex(/^did:privy:[a-zA-Z0-9_-]{1,128}$/);
export interface PrivyIdentityGateway {
  verifyLink(supabaseUserId: string, privyUserId: string): Promise<void>;
}

// A narrow, read-only adapter for the isolated identity proof. No wallet authority.
export function createPrivyIdentityGateway(
  env: Environment,
  transport: typeof fetch = fetch,
): PrivyIdentityGateway {
  return {
    async verifyLink(supabaseUserId, privyUserId) {
      if (!env.PRIVY_APP_ID || !env.PRIVY_APP_SECRET)
        throw new ApiError(503, "PRIVY_NOT_CONFIGURED", "Privy identity is not configured");
      if (
        !z.uuid().safeParse(supabaseUserId).success ||
        !privyUserIdSchema.safeParse(privyUserId).success
      )
        throw new ApiError(403, "PRIVY_IDENTITY_MISMATCH", "Identity link could not be verified");
      let data: unknown;
      try {
        const response = await transport(
          `https://api.privy.io/v1/users/${encodeURIComponent(privyUserId)}`,
          {
            method: "GET",
            redirect: "error",
            signal: AbortSignal.timeout(env.PRIVY_REQUEST_TIMEOUT_MS),
            headers: {
              Authorization: `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString("base64")}`,
              "privy-app-id": env.PRIVY_APP_ID,
              Accept: "application/json",
            },
          },
        );
        if (response.status === 404)
          throw new ApiError(403, "PRIVY_IDENTITY_MISMATCH", "Identity link could not be verified");
        if (!response.ok) throw new Error();
        data = await response.json();
      } catch (error) {
        if (error instanceof ApiError) throw error;
        // Never surface provider bodies, Basic auth headers or SDK diagnostics.
        throw new ApiError(503, "PRIVY_IDENTITY_UNAVAILABLE", "Privy identity is unavailable");
      }
      const user = z
        .object({
          id: privyUserIdSchema,
          linked_accounts: z.array(
            z.object({
              type: z.string(),
              custom_user_id: z.string().optional(),
            }),
          ),
        })
        .safeParse(data);
      if (
        !user.success ||
        user.data.id !== privyUserId ||
        !user.data.linked_accounts.some(
          (account) => account.type === "custom_auth" && account.custom_user_id === supabaseUserId,
        )
      )
        throw new ApiError(403, "PRIVY_IDENTITY_MISMATCH", "Identity link could not be verified");
    },
  };
}
