import assert from "node:assert/strict";
import { test } from "node:test";
import { EnvironmentError, parseEnvironment, MAINNET_USDC_MINT } from "../../src/config/env.js";
import { testEnvironmentInput } from "../support/environment.js";

test("parses complete environment with explicit runtime and migration connections", () => {
  const env = parseEnvironment(testEnvironmentInput);
  assert.equal(env.PORT, 0);
  assert.equal(env.DB_POOL_MAX, 3);
  assert.equal(env.PIX_MODE, "sandbox");
});

test("Brevo API key alone does not configure the existing SMTP transport", () => {
  const env = parseEnvironment({ ...testEnvironmentInput, BREVO_API_KEY: "private-sentinel" });
  assert.equal(env.SMTP_HOST, undefined);
  assert.equal(env.SMTP_PASSWORD, undefined);
});

test("reports invalid configuration field names without values", () => {
  const sentinel = "a-secret-value-that-must-never-be-returned";
  assert.throws(
    () =>
      parseEnvironment({ ...testEnvironmentInput, DATABASE_URL: sentinel, WORKER_SECRET: "short" }),
    (error) =>
      error instanceof EnvironmentError &&
      error.fields.includes("DATABASE_URL") &&
      !error.message.includes(sentinel),
  );
  assert.throws(() => parseEnvironment({}), EnvironmentError);
});

test("rejects network/mint mismatch and invalid key material", () => {
  for (const fields of [
    { SOLANA_NETWORK: "mainnet" },
    { USDC_MINT: "wrong-mint" },
    { TREASURY_KEY_ENCRYPTION_KEY: "invalid" },
  ]) {
    assert.throws(() => parseEnvironment({ ...testEnvironmentInput, ...fields }), EnvironmentError);
  }
});

test("mainnet requires native mint and disabled sandbox, without rewriting development configuration", () => {
  const env = parseEnvironment({
    ...testEnvironmentInput,
    SOLANA_NETWORK: "mainnet",
    USDC_MINT: MAINNET_USDC_MINT,
    PIX_MODE: "disabled",
  });
  assert.equal(env.SOLANA_NETWORK, "mainnet");
  assert.equal(env.USDC_MINT, MAINNET_USDC_MINT);
  assert.throws(
    () =>
      parseEnvironment({
        ...testEnvironmentInput,
        SOLANA_NETWORK: "mainnet",
        USDC_MINT: MAINNET_USDC_MINT,
      }),
    EnvironmentError,
  );
});

test("rejects unsafe production TLS, invalid worker budgets and partial SMTP credentials", () => {
  for (const fields of [
    { NODE_ENV: "production", PORT: "3000", DB_SSL: "disable" },
    { WORKER_BUDGET_MS: "20000", WORKER_LEASE_MS: "10000" },
    { SMTP_HOST: "smtp.example.com" },
    { SMTP_USER: "a-user" },
    { FRONTEND_URL: "https://example.com/a-path" },
  ])
    assert.throws(() => parseEnvironment({ ...testEnvironmentInput, ...fields }), EnvironmentError);
});
