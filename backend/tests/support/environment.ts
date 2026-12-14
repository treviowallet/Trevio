import { DEVNET_USDC_MINT, parseEnvironment } from "../../src/config/env.js";

export const testEnvironmentInput: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  HOST: "127.0.0.1",
  PORT: "0",
  LOG_LEVEL: "silent",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:55432/trevio_test",
  DIRECT_DATABASE_URL: "postgresql://test:test@127.0.0.1:55432/trevio_test",
  DB_SSL: "disable",
  SUPABASE_URL: "https://trevio-test.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
  FRONTEND_URL: "http://localhost:5173",
  WORKER_SECRET: "test-worker-secret-with-at-least-32-characters",
  SOLANA_RPC_URL: "https://api.devnet.solana.com",
  SOLANA_NETWORK: "devnet",
  USDC_MINT: DEVNET_USDC_MINT,
  TREASURY_KEY_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  SANDBOX_FUNDING_SIGNER_REFERENCE: "test-funding-signer",
  PIX_MODE: "sandbox",
  PIX_SANDBOX_EVENT_SECRET: "test-sandbox-secret-with-at-least-32-characters",
};

export const testEnvironment = parseEnvironment(testEnvironmentInput);
