import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import { ApiError } from "../plugins/errors.js";
import type { Clock } from "../utils/periods.js";
import { systemClock } from "../utils/periods.js";

export interface Identity {
  userId: string;
  token: string;
}
export interface CurrentUser {
  userId: string;
  email: string;
  emailVerified: boolean;
}
export interface AuthGateway {
  authenticate(token: string): Promise<Identity>;
  currentUser(token: string): Promise<CurrentUser>;
}
type AuthClient = Pick<SupabaseClient["auth"], "getClaims" | "getUser">;
const claimsSchema = z.object({
  sub: z.uuid(),
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number().int(),
  role: z.literal("authenticated"),
  session_id: z.uuid(),
  iat: z.number().int().optional(),
  nbf: z.number().int().optional(),
  is_anonymous: z.boolean().optional(),
});
const invalid = () =>
  new ApiError(401, "INVALID_ACCESS_TOKEN", "A valid user access token is required");

export function createAuthGateway(
  env: Environment,
  options: { client?: AuthClient; fetch?: typeof fetch; clock?: Clock } = {},
): AuthGateway {
  const auth =
    options.client ??
    createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch:
          options.fetch ??
          ((input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5000) })),
      },
    }).auth;
  const issuer = `${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1`;
  const clock = options.clock ?? systemClock;
  return {
    async authenticate(token) {
      if (!token || token.length > 16384) throw invalid();
      let claims: unknown;
      try {
        const result = await auth.getClaims(token);
        if (result.error || !result.data) throw invalid();
        claims = result.data.claims;
      } catch {
        throw invalid();
      }
      const parsed = claimsSchema.safeParse(claims);
      if (!parsed.success) throw invalid();
      const c = parsed.data;
      const now = Math.floor(clock().getTime() / 1000);
      const audience = Array.isArray(c.aud) ? c.aud : [c.aud];
      if (
        c.iss !== issuer ||
        !audience.includes("authenticated") ||
        c.exp <= now ||
        (c.nbf !== undefined && c.nbf > now) ||
        (c.iat !== undefined && c.iat > now + 60) ||
        c.is_anonymous
      )
        throw invalid();
      return { userId: c.sub, token };
    },
    async currentUser(token) {
      try {
        const { data, error } = await auth.getUser(token);
        if (error || !data.user || !z.uuid().safeParse(data.user.id).success || !data.user.email)
          throw invalid();
        return {
          userId: data.user.id,
          email: data.user.email.trim().toLowerCase(),
          emailVerified: Boolean(data.user.email_confirmed_at),
        };
      } catch {
        throw invalid();
      }
    },
  };
}
