import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { MAINNET_USDC_MINT, type Environment } from "../../src/config/env.js";
import { createDatabase } from "../../src/plugins/database.js";
import { signerResolver, withFundingSigner } from "../../src/modules/treasuries/signers.js";
import { topupService } from "../../src/modules/topups/service.js";
import { processSandboxEvent } from "../../src/modules/topups/events.js";
import { testEnvironment } from "../support/environment.js";

test("mainnet has no Pix sandbox endpoints and direct sandbox calls cannot create jobs or use local keys", async (t) => {
  const env: Environment = {
    ...testEnvironment,
    NODE_ENV: "production" as const,
    SOLANA_NETWORK: "mainnet" as const,
    USDC_MINT: MAINNET_USDC_MINT,
    PIX_MODE: "disabled" as const,
  };
  // Lazy pool: the denied paths below must not make database or external requests.
  const database = createDatabase(testEnvironment);
  const app = buildApp({ env, database, logger: false });
  t.after(() => app.close());
  for (const url of [
    "/topup-quotes",
    "/topup-orders",
    "/sandbox/topup-orders/11111111-1111-4111-8111-111111111111/events",
  ])
    assert.equal((await app.inject({ method: "POST", url, payload: {} })).statusCode, 404);
  const scope = {
    companyId: "unused",
    membershipId: "unused",
    actorUserId: "unused",
    role: "ADMIN" as const,
  };
  await assert.rejects(
    topupService(database.prisma, env).createQuote(scope, {
      treasuryId: "unused",
      fiatAmount: "10",
    }),
    { code: "SANDBOX_DISABLED" },
  );
  await assert.rejects(processSandboxEvent(database.prisma, env, scope, {}), {
    code: "SANDBOX_DISABLED",
  });
  await assert.rejects(
    signerResolver(database.prisma, env).withTreasury("unused", "unused", async () => {
      throw new Error("Must not sign");
    }),
    { code: "DELEGATED_SIGNER_REQUIRED" },
  );
  await assert.rejects(
    withFundingSigner(env, undefined, async () => {
      throw new Error("Must not fund");
    }),
    { code: "SANDBOX_DISABLED" },
  );
  const paths = (await app.inject("/docs/json")).json().paths;
  assert.equal(paths["/topup-quotes"], undefined);
  assert.equal(paths["/topup-orders"], undefined);
});
