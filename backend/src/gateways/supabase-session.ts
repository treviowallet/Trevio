import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import { ApiError } from "../plugins/errors.js";

export const sessionUserSchema = z.object({ id: z.uuid(), email: z.email().nullable() });
export const sessionSchema = z.object({
  access_token: z.string().min(1).max(16384),
  refresh_token: z.string().min(1).max(8192),
  token_type: z.literal("bearer"),
  expires_in: z.number().int().positive(),
  expires_at: z.number().int().positive(),
});
export const sessionResultSchema = z.object({ user: sessionUserSchema, session: sessionSchema });
export const signupResultSchema = z.object({
  user: sessionUserSchema,
  session: sessionSchema.nullable(),
  requiresEmailConfirmation: z.boolean(),
});
export type Credentials = { email: string; password: string };
export type SessionResult = z.infer<typeof sessionResultSchema>;
export type SignupResult = z.infer<typeof signupResultSchema>;
export interface SessionGateway {
  signup(credentials: Credentials): Promise<SignupResult>;
  login(credentials: Credentials): Promise<SessionResult>;
  refresh(refreshToken: string): Promise<SessionResult>;
}

type Operation = "signup" | "login" | "refresh";
const unavailable = () => new ApiError(502, "AUTH_UNAVAILABLE", "Authentication is unavailable");
function providerError(operation: Operation, error: { status?: number; code?: string }) {
  if (error.status === 429)
    return new ApiError(429, "AUTH_RATE_LIMITED", "Too many authentication attempts");
  if (error.code === "email_not_confirmed")
    return new ApiError(403, "EMAIL_CONFIRMATION_REQUIRED", "Email confirmation is required");
  if (!error.status || error.status >= 500) return unavailable();
  if (operation === "login")
    return new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  if (operation === "refresh")
    return new ApiError(401, "INVALID_REFRESH_TOKEN", "A valid refresh token is required");
  if (error.code === "weak_password")
    return new ApiError(400, "PASSWORD_REQUIREMENTS_NOT_MET", "Password requirements are not met");
  // Do not distinguish an existing account from another signup refusal.
  return new ApiError(400, "AUTH_SIGNUP_REJECTED", "Signup could not be accepted");
}

export function createSessionGateway(
  env: Environment,
  options: { fetch?: typeof fetch } = {},
): SessionGateway {
  async function run(operation: Operation, input: Credentials | string) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.AUTH_REQUEST_TIMEOUT_MS);
    let transportFailed = false;
    const terminalFailure = () =>
      new Response(
        JSON.stringify({ code: "session_transport_failed", message: "Auth unavailable" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        },
      );
    // One client per operation: refresh/login never mutate the JWT verifier or
    // another user's session. All SDK requests share this operation's deadline.
    const client = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        debug: false,
      },
      global: {
        fetch: async (url, init) => {
          try {
            controller.signal.throwIfAborted();
            const response = await (options.fetch ?? fetch)(url, {
              ...init,
              signal: controller.signal,
            });
            if (response.status < 500) return response;
          } catch {
            // Never pass a raw transport exception (which may contain secrets)
            // to SDK logging. A terminal response also prevents its refresh
            // retry loop from extending the deadline or issuing extra requests.
          }
          transportFailed = true;
          return terminalFailure();
        },
      },
    });
    try {
      const result =
        operation === "signup"
          ? await client.auth.signUp({
              ...(input as Credentials),
              options: { emailRedirectTo: env.FRONTEND_URL },
            })
          : operation === "login"
            ? await client.auth.signInWithPassword(input as Credentials)
            : await client.auth.refreshSession({ refresh_token: input as string });
      if (controller.signal.aborted)
        throw new ApiError(504, "AUTH_TIMEOUT", "Authentication timed out");
      if (transportFailed) throw unavailable();
      if (result.error) throw providerError(operation, result.error);
      const user = sessionUserSchema.safeParse({
        id: result.data.user?.id,
        email: result.data.user?.email ?? null,
      });
      if (!user.success) throw unavailable();
      const session = result.data.session ? sessionSchema.safeParse(result.data.session) : null;
      if (session && !session.success) throw unavailable();
      if (result.data.session && result.data.session.user.id !== user.data.id) throw unavailable();
      const projected = { user: user.data, session: session?.data ?? null };
      if (operation === "signup")
        return { ...projected, requiresEmailConfirmation: projected.session === null };
      if (!projected.session) throw unavailable();
      return { ...projected, session: projected.session };
    } catch (error) {
      if (controller.signal.aborted)
        throw new ApiError(504, "AUTH_TIMEOUT", "Authentication timed out");
      if (error instanceof ApiError) throw error;
      throw unavailable();
    } finally {
      clearTimeout(timer);
      await client.auth.stopAutoRefresh();
    }
  }
  return {
    signup: (credentials) => run("signup", credentials) as Promise<SignupResult>,
    login: (credentials) => run("login", credentials) as Promise<SessionResult>,
    refresh: (token) => run("refresh", token) as Promise<SessionResult>,
  };
}
