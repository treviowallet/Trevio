import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { address } from "@solana/kit";
import { createDatabase } from "../../src/plugins/database.js";
import { MAINNET_USDC_MINT, type Environment } from "../../src/config/env.js";
import { expenseService } from "../../src/modules/expenses/service.js";
import { recordObservedDeposit } from "../../src/modules/transactions/repository.js";
import { runTreasurySynchronization } from "../../src/modules/treasuries/synchronization.js";
import { claimOutbox } from "../../src/modules/workers/leases.js";
import { companyFixture } from "../support/fixtures.js";
import { observeTestBalance } from "../support/financial-fixtures.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";

test("mainnet runtime cannot authorize, publish balances or attribute a deposit to a Devnet treasury", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  const env: Environment = {
    ...testEnvironment,
    SOLANA_NETWORK: "mainnet",
    USDC_MINT: MAINNET_USDC_MINT,
    PIX_MODE: "disabled",
  };
  const a = await companyFixture(database.prisma);
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { status: "ACTIVE" },
  });
  await observeTestBalance(database.prisma, a, 100_000_000n, new Date());
  const scope = {
    companyId: a.companyId,
    membershipId: a.membership.id,
    actorUserId: a.authUserId,
    role: "ADMIN" as const,
  };
  await assert.rejects(
    expenseService(database.prisma, env).create(scope, randomUUID(), {
      spendingAccountId: a.account.id,
      categoryId: a.category.id,
      amount: "1",
      recipientWalletAddress: address("11111111111111111111111111111111"),
      merchantName: null,
      description: null,
    }),
    { code: "SOLANA_NETWORK_MISMATCH" },
  );
  assert.equal(await database.prisma.paymentJob.count({ where: { companyId: a.companyId } }), 0);
  await assert.rejects(
    database.prisma.$transaction((tx) =>
      recordObservedDeposit(
        tx,
        { companyId: a.companyId, treasuryId: a.treasury.id },
        {
          network: "mainnet",
          tokenMint: MAINNET_USDC_MINT,
          signature: "mainnet-test-signature",
          instructionIndex: 0,
          amountAtomic: 1n,
          slot: 200n,
          finalizedAt: new Date(),
          sourceWalletAddress: "outside",
          destinationWalletAddress: a.treasury.walletAddress,
        },
      ),
    ),
    { code: "NOT_FOUND" },
  );
  await database.prisma.outboxMessage.updateMany({ data: { nextRunAt: new Date("2100-01-01") } });
  await database.prisma.outboxMessage.create({
    data: {
      companyId: a.companyId,
      kind: "TREASURY_SYNC",
      deduplicationKey: a.treasury.id,
      nextRunAt: new Date(0),
      payload: { treasuryId: a.treasury.id },
    },
  });
  const lease = await claimOutbox(database.prisma, testEnvironment.WORKER_LEASE_MS);
  assert(lease);
  let rpcCalls = 0;
  const impossible = async (): Promise<never> => {
    rpcCalls++;
    throw new Error("Must not mix networks");
  };
  const result = await runTreasurySynchronization(
    database.prisma,
    env,
    {
      prepareTransfer: impossible,
      broadcast: impossible,
      getTransferStatus: impossible,
      getUsdcBalance: impossible,
    },
    lease,
    new AbortController().signal,
  );
  assert.equal(result.status, "WAITING");
  assert.equal(rpcCalls, 0);
  assert.equal(
    await database.prisma.treasuryBalanceObservation.count({ where: { companyId: a.companyId } }),
    1,
  );
  assert.equal(
    (await database.prisma.treasury.findUniqueOrThrow({ where: { id: a.treasury.id } })).network,
    "devnet",
  );
});
