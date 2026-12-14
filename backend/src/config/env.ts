import { z } from "zod";
import { solanaNetworkSchema, nativeUsdcSchema, matchesNativeUsdc } from "./solana-network.js";
export { DEVNET_USDC_MINT, MAINNET_USDC_MINT } from "./solana-network.js";

const optionalText = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);
const postgresUrl = z.url().refine((value) => /^postgres(ql)?:\/\//.test(value));
const httpUrl = z.url().refine((value) => /^https?:\/\//.test(value));
const integer = (fallback: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().min(1).default("127.0.0.1"),
    PORT: integer(3000, 0, 65535),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    DATABASE_URL: postgresUrl,
    // Only the Prisma CLI needs the direct URL; runtime never uses it as a fallback.
    DIRECT_DATABASE_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      postgresUrl.optional(),
    ),
    DB_POOL_MAX: integer(3, 1, 20),
    DB_CONNECT_TIMEOUT_MS: integer(5000, 100, 30000),
    DB_IDLE_TIMEOUT_MS: integer(10000, 100, 60000),
    DB_STATEMENT_TIMEOUT_MS: integer(5000, 100, 30000),
    DB_SSL: z.enum(["verify", "disable"]).default("verify"),
    DB_SSL_CA: optionalText,
    SUPABASE_URL: httpUrl,
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    SUPABASE_SECRET_KEY: optionalText,
    PRIVY_APP_ID: optionalText,
    PRIVY_APP_SECRET: optionalText,
    PRIVY_SIGNER_QUORUM_ID: optionalText,
    PRIVY_REQUEST_TIMEOUT_MS: integer(5000, 100, 30000),
    AUTH_REQUEST_TIMEOUT_MS: integer(5000, 100, 30000),
    AUTH_RATE_LIMIT_MAX: integer(10, 1, 100),
    AUTH_RATE_LIMIT_WINDOW_MS: integer(60000, 1000, 3600000),
    FRONTEND_URL: httpUrl.refine((value) => new URL(value).origin === value.replace(/\/$/, "")),
    WORKER_SECRET: z.string().min(32),
    WORKER_BATCH_SIZE: integer(5, 1, 50),
    WORKER_BUDGET_MS: integer(20000, 1000, 50000),
    WORKER_LEASE_MS: integer(60000, 10000, 300000),
    SOLANA_RPC_URL: httpUrl,
    SOLANA_RPC_TIMEOUT_MS: integer(5000, 100, 30000),
    SOLANA_NETWORK: solanaNetworkSchema,
    USDC_MINT: nativeUsdcSchema,
    TREASURY_KEY_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .refine((value) => Buffer.from(value, "base64").length === 32),
    SANDBOX_FUNDING_SIGNER_REFERENCE: z.string().min(1),
    SANDBOX_FUNDING_SIGNER_FILE: optionalText,
    PIX_MODE: z.enum(["sandbox", "disabled"]),
    PIX_SANDBOX_EVENT_SECRET: z.string().min(32),
    SANDBOX_BRL_PER_USDC: z
      .string()
      .regex(/^[1-9]\d*(\.\d{1,8})?$/)
      .default("5.08"),
    SANDBOX_NETWORK_FEE_CENTS: z.string().regex(/^\d+$/).default("990"),
    SANDBOX_SERVICE_FEE_CENTS: z.string().regex(/^\d+$/).default("2000"),
    TOPUP_QUOTE_TTL_SECONDS: integer(300, 30, 3600),
    TOPUP_ORDER_TTL_SECONDS: integer(900, 60, 86400),
    INVITATION_TTL_SECONDS: integer(604800, 300, 2592000),
    BALANCE_MAX_AGE_MS: integer(30000, 1000, 300000),
    SMTP_HOST: optionalText,
    SMTP_PORT: integer(465, 1, 65535),
    SMTP_USER: optionalText,
    SMTP_PASSWORD: optionalText,
    INVITATION_FROM: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.email().optional(),
    ),
  })
  .superRefine((env, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (!matchesNativeUsdc(env.SOLANA_NETWORK, env.USDC_MINT))
      issue("USDC_MINT", "Native mint does not match network");
    if (env.SOLANA_NETWORK === "mainnet" && env.PIX_MODE !== "disabled")
      issue("PIX_MODE", "Sandbox must be disabled on mainnet");
    if (env.NODE_ENV === "production" && env.PORT === 0) issue("PORT", "Invalid production port");
    if (env.WORKER_LEASE_MS <= env.WORKER_BUDGET_MS) {
      issue("WORKER_LEASE_MS", "Lease must exceed processing budget");
    }
    if (env.NODE_ENV === "production" && env.DB_SSL === "disable") {
      issue("DB_SSL", "TLS is required in production");
    }
    if (env.SMTP_HOST && !env.INVITATION_FROM) issue("INVITATION_FROM", "Sender is required");
    if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) {
      issue("SMTP_USER", "SMTP credentials must be configured together");
    }
  });

export type Environment = z.output<typeof environmentSchema>;

export class EnvironmentError extends Error {
  constructor(public readonly fields: readonly string[]) {
    // Never propagate Zod messages: literal errors may include configured secrets.
    super(`Invalid backend configuration: ${fields.join(", ")}`);
    this.name = "EnvironmentError";
  }
}

export function parseEnvironment(input: NodeJS.ProcessEnv): Environment {
  const result = environmentSchema.safeParse({
    ...input,
    // Compatibility with the already verified local quorum variable; no secret copying.
    PRIVY_SIGNER_QUORUM_ID: input.PRIVY_SIGNER_QUORUM_ID || input.PRIVY_WALLET_ID,
  });
  if (!result.success) {
    throw new EnvironmentError([
      ...new Set(result.error.issues.map((issue) => issue.path.join("."))),
    ]);
  }
  return result.data;
}
