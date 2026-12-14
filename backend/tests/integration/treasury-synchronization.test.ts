import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { generateKeyPairSigner, address } from "@solana/kit";
import { createDatabase } from "../../src/plugins/database.js";
import {
  runTreasurySynchronization,
  ensureSynchronizationJobs,
  type BalanceGateway,
} from "../../src/modules/treasuries/synchronization.js";
import type { OutboxLease } from "../../src/modules/workers/leases.js";
import type { TransferStatus } from "../../src/gateways/payments.js";
import type { DepositScanner } from "../../src/gateways/solana/deposits.js";
import { testEnvironment } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { companyFixture } from "../support/fixtures.js";
import { committedExpense } from "../support/financial-fixtures.js";

async function setup(t: { after(fn: () => Promise<void>): void }) {
  const db = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => db.close());
  const a = await companyFixture(db.prisma),
    wallet = await generateKeyPairSigner(),
    recipient = await generateKeyPairSigner();
  a.treasury = await db.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { walletAddress: wallet.address, status: "ACTIVE" },
  });
  const job = await db.prisma.outboxMessage.create({
    data: {
      companyId: a.companyId,
      kind: "TREASURY_SYNC",
      deduplicationKey: a.treasury.id,
      payload: { treasuryId: a.treasury.id },
      status: "RUNNING",
      leaseToken: randomUUID(),
      leaseUntil: new Date(Date.now() + 60000),
    },
  });
  const lease: OutboxLease = {
    id: job.id,
    companyId: a.companyId,
    kind: "TREASURY_SYNC",
    leaseToken: job.leaseToken!,
    attempts: 0,
    recovered: false,
    ageMs: 0,
  };
  let outcome: TransferStatus = { status: "UNKNOWN" },
    slot = 125n,
    hook = async () => {};
  const gateway: BalanceGateway = {
    prepareTransfer: async () => {
      throw new Error("Sync cannot prepare");
    },
    broadcast: async () => {
      throw new Error("Sync cannot broadcast");
    },
    getTransferStatus: async () => outcome,
    getUsdcBalance: async (_wallet, _signal, min) => {
      assert.equal(_wallet, wallet.address);
      assert.ok(min === undefined || slot >= min);
      await hook();
      return {
        walletAddress: wallet.address,
        tokenAccountAddress: recipient.address,
        exists: true,
        amountAtomic: 9000000n,
        slot,
        commitment: "finalized",
        observedAt: new Date(),
      };
    },
  };
  const run = (scanner?: DepositScanner) =>
    runTreasurySynchronization(
      db.prisma,
      testEnvironment,
      gateway,
      lease,
      new AbortController().signal,
      scanner,
    );
  async function attempt() {
    const expense = await committedExpense(db.prisma, a, {
      amountAtomic: 1000000n,
      at: new Date(),
    });
    await db.prisma.paymentJob.create({ data: { companyId: a.companyId, expenseId: expense.id } });
    const b = await db.prisma.blockchainTransaction.create({
      data: {
        companyId: a.companyId,
        treasuryId: a.treasury.id,
        expenseId: expense.id,
        kind: "EXPENSE_PAYMENT",
        signedTransaction: "fake-bytes",
        recentBlockhash: "fake-blockhash",
        lastValidBlockHeight: 100n,
        tokenMint: testEnvironment.USDC_MINT,
        signature: randomUUID(),
        sourceWalletAddress: wallet.address,
        destinationWalletAddress: expense.recipientWalletAddress,
        amountAtomic: expense.amountAtomic,
      },
    });
    return { expense, b };
  }
  return {
    db,
    a,
    job,
    lease,
    gateway,
    run,
    attempt,
    setOutcome: (value: TransferStatus) => {
      outcome = value;
    },
    setSlot: (value: bigint) => {
      slot = value;
    },
    setHook: (value: () => Promise<void>) => {
      hook = value;
    },
  };
}

test("sync discovery deduplicates jobs without replacing leases, publishes real-shaped zero-safe balances and schedules recurring database-time reads", async (t) => {
  const f = await setup(t);
  await ensureSynchronizationJobs(f.db.prisma);
  await ensureSynchronizationJobs(f.db.prisma);
  assert.equal(
    await f.db.prisma.outboxMessage.count({
      where: { companyId: f.a.companyId, kind: "TREASURY_SYNC" },
    }),
    1,
  );
  assert.equal(
    (await f.db.prisma.outboxMessage.findUniqueOrThrow({ where: { id: f.job.id } })).leaseToken,
    f.lease.leaseToken,
  );
  assert.deepEqual(await f.run(), { status: "DONE" });
  const balance = await f.db.prisma.treasuryBalanceObservation.findFirstOrThrow({
    where: { companyId: f.a.companyId },
  });
  assert.equal(balance.amountAtomic, 9000000n);
  assert.equal(balance.slot, 125n);
  assert.equal(balance.status, "RECONCILED");
  const job = await f.db.prisma.outboxMessage.findUniqueOrThrow({ where: { id: f.job.id } });
  assert.equal(job.status, "WAITING");
  assert.equal(job.leaseToken, null);
  assert.equal(job.lastError, null);
  assert.ok(job.nextRunAt > new Date());
});

test("UNKNOWN attempt preserves reservation and publishes UNRECONCILED instead of freeing credit", async (t) => {
  const f = await setup(t),
    { expense } = await f.attempt();
  assert.deepEqual(await f.run(), { status: "WAITING" });
  assert.equal(
    (
      await f.db.prisma.treasuryBalanceObservation.findFirstOrThrow({
        where: { companyId: f.a.companyId },
      })
    ).status,
    "UNRECONCILED",
  );
  assert.equal(
    (await f.db.prisma.expenseReservation.findFirstOrThrow({ where: { expenseId: expense.id } }))
      .status,
    "ACTIVE",
  );
});

test("sync settles finalized expense before compatible snapshot, consuming reservation exactly once", async (t) => {
  const f = await setup(t),
    { expense, b } = await f.attempt();
  f.setOutcome({ status: "FINALIZED", slot: 124n, finalizedAt: new Date(Date.now() - 1000) });
  assert.deepEqual(await f.run(), { status: "DONE" });
  assert.equal(
    (await f.db.prisma.expense.findUniqueOrThrow({ where: { id: expense.id } })).status,
    "CONFIRMED",
  );
  assert.equal(
    (await f.db.prisma.expenseReservation.findFirstOrThrow({ where: { expenseId: expense.id } }))
      .status,
    "CONSUMED",
  );
  assert.equal(
    (await f.db.prisma.blockchainTransaction.findUniqueOrThrow({ where: { id: b.id } })).slot,
    124n,
  );
  assert.equal(
    (
      await f.db.prisma.treasuryBalanceObservation.findFirstOrThrow({
        where: { companyId: f.a.companyId },
      })
    ).status,
    "RECONCILED",
  );
});

test("new attempt version during RPC fences the snapshot, and older chain slots never replace a newer snapshot", async (t) => {
  const f = await setup(t);
  f.setHook(async () => {
    await f.attempt();
    await f.db.prisma.treasury.update({
      where: { id: f.a.treasury.id },
      data: { attemptVersion: { increment: 1 } },
    });
  });
  assert.deepEqual(await f.run(), { status: "WAITING" });
  assert.equal(
    await f.db.prisma.treasuryBalanceObservation.count({ where: { companyId: f.a.companyId } }),
    0,
  );
  assert.equal(
    (await f.db.prisma.outboxMessage.findUniqueOrThrow({ where: { id: f.job.id } })).lastError,
    "BALANCE_OBSERVATION_FENCED",
  );
  f.setHook(async () => {});
  await f.db.prisma.outboxMessage.update({
    where: { id: f.job.id },
    data: {
      status: "RUNNING",
      leaseToken: f.lease.leaseToken,
      leaseUntil: new Date(Date.now() + 60000),
    },
  });
  await f.db.prisma.treasuryBalanceObservation.create({
    data: {
      companyId: f.a.companyId,
      treasuryId: f.a.treasury.id,
      amountAtomic: 9000000n,
      slot: 130n,
      observedAt: new Date(),
      commitment: "finalized",
      status: "RECONCILED",
      attemptVersion: 1,
    },
  });
  assert.deepEqual(await f.run(), { status: "WAITING" });
  assert.equal(
    await f.db.prisma.treasuryBalanceObservation.count({ where: { companyId: f.a.companyId } }),
    1,
  );
  assert.equal(
    (await f.db.prisma.outboxMessage.findUniqueOrThrow({ where: { id: f.job.id } })).lastError,
    "BALANCE_OBSERVATION_OUTDATED",
  );
});

test("lost synchronization lease rolls back publication and leaves the new owner's lease intact", async (t) => {
  const f = await setup(t),
    replacement = randomUUID();
  f.setHook(async () => {
    await f.db.prisma.outboxMessage.update({
      where: { id: f.job.id },
      data: { leaseToken: replacement },
    });
  });
  assert.deepEqual(await f.run(), { status: "FENCED" });
  assert.equal(
    await f.db.prisma.treasuryBalanceObservation.count({ where: { companyId: f.a.companyId } }),
    0,
  );
  assert.equal(
    (await f.db.prisma.outboxMessage.findUniqueOrThrow({ where: { id: f.job.id } })).leaseToken,
    replacement,
  );
});

test("incoming finalized sandbox proof preserves paidAt, completes delivery without fabricated credit and remains scoped", async (t) => {
  const f = await setup(t),
    paidAt = new Date(Date.now() - 5000);
  await f.db.prisma.topUpOrder.update({
    where: { id: f.a.order.id },
    data: { status: "DELIVERING", paidAt },
  });
  await f.db.prisma.paymentJob.create({
    data: { companyId: f.a.companyId, topUpOrderId: f.a.order.id },
  });
  await f.db.prisma.blockchainTransaction.create({
    data: {
      companyId: f.a.companyId,
      treasuryId: f.a.treasury.id,
      topUpOrderId: f.a.order.id,
      kind: "SANDBOX_TOPUP",
      signedTransaction: "fake-bytes",
      recentBlockhash: "fake-blockhash",
      lastValidBlockHeight: 100n,
      tokenMint: testEnvironment.USDC_MINT,
      signature: randomUUID(),
      sourceWalletAddress: address("11111111111111111111111111111111"),
      destinationWalletAddress: f.a.treasury.walletAddress,
      amountAtomic: f.a.quote.usdcAmountAtomic,
    },
  });
  f.setOutcome({ status: "FINALIZED", slot: 124n, finalizedAt: new Date(Date.now() - 1000) });
  assert.deepEqual(await f.run(), { status: "DONE" });
  const order = await f.db.prisma.topUpOrder.findUniqueOrThrow({ where: { id: f.a.order.id } });
  assert.equal(order.status, "COMPLETED");
  assert.equal(order.paidAt?.getTime(), paidAt.getTime());
  assert.equal(
    (
      await f.db.prisma.treasuryBalanceObservation.findFirstOrThrow({
        where: { companyId: f.a.companyId },
      })
    ).amountAtomic,
    9000000n,
    "observed amount is not increased by quote value",
  );
});

test("scanner checkpoint and per-instruction deposits commit together, replay once and exclude only the exact sandbox instruction", async (t) => {
  const f = await setup(t),
    signature = randomUUID(),
    source = "11111111111111111111111111111111",
    destination = f.a.treasury.walletAddress;
  await f.db.prisma.blockchainTransaction.create({
    data: {
      companyId: f.a.companyId,
      treasuryId: f.a.treasury.id,
      topUpOrderId: f.a.order.id,
      kind: "SANDBOX_TOPUP",
      tokenMint: testEnvironment.USDC_MINT,
      signature,
      instructionIndex: 1,
      sourceWalletAddress: source,
      destinationWalletAddress: destination,
      destinationTokenAccountAddress: destination,
      amountAtomic: f.a.quote.usdcAmountAtomic,
      signedTransaction: "fake-bytes",
      recentBlockhash: "fake-blockhash",
      lastValidBlockHeight: 100n,
    },
  });
  const common = {
    network: "devnet" as const,
    tokenMint: testEnvironment.USDC_MINT,
    signature,
    sourceWalletAddress: source,
    destinationWalletAddress: destination,
    destinationTokenAccountAddress: destination,
    amountAtomic: 10n,
    slot: 124n,
    finalizedAt: new Date(Date.now() - 1000),
  };
  const scanner: DepositScanner = {
    scan: async () => ({
      deposits: [
        { ...common, instructionIndex: 1, amountAtomic: f.a.quote.usdcAmountAtomic },
        { ...common, instructionIndex: 2 },
        { ...common, instructionIndex: 3 },
      ],
      nextCheckpoint: "fake-checkpoint",
    }),
  };
  const results = await Promise.all([f.run(scanner), f.run(scanner)]);
  assert.ok(results.some((r) => r.status === "WAITING"));
  assert.equal(
    await f.db.prisma.blockchainTransaction.count({
      where: { companyId: f.a.companyId, kind: "TREASURY_DEPOSIT" },
    }),
    2,
  );
  assert.equal(
    (await f.db.prisma.treasury.findUniqueOrThrow({ where: { id: f.a.treasury.id } }))
      .depositCheckpoint,
    "fake-checkpoint",
  );
  await f.db.prisma.outboxMessage.update({
    where: { id: f.job.id },
    data: {
      status: "RUNNING",
      leaseToken: f.lease.leaseToken,
      leaseUntil: new Date(Date.now() + 60000),
    },
  });
  await f.run(scanner);
  assert.equal(
    await f.db.prisma.blockchainTransaction.count({
      where: { companyId: f.a.companyId, kind: "TREASURY_DEPOSIT" },
    }),
    2,
  );
  assert.equal(
    (
      await f.db.prisma.treasuryBalanceObservation.findFirstOrThrow({
        where: { companyId: f.a.companyId },
      })
    ).amountAtomic,
    9000000n,
  );
});

test("losing checkpoint ownership during RPC cannot publish a partial deposit page or overwrite its successor", async (t) => {
  const f = await setup(t);
  f.setHook(async () => {
    await f.db.prisma.treasury.update({
      where: { id: f.a.treasury.id },
      data: { depositCheckpoint: "successor-checkpoint" },
    });
  });
  const scanner: DepositScanner = {
    scan: async () => ({
      deposits: [
        {
          network: "devnet",
          tokenMint: testEnvironment.USDC_MINT,
          signature: randomUUID(),
          instructionIndex: 0,
          sourceWalletAddress: "11111111111111111111111111111111",
          destinationWalletAddress: f.a.treasury.walletAddress,
          amountAtomic: 10n,
          slot: 124n,
          finalizedAt: new Date(Date.now() - 1000),
        },
      ],
      nextCheckpoint: "old-checkpoint",
    }),
  };
  assert.deepEqual(await f.run(scanner), { status: "WAITING" });
  assert.equal(
    await f.db.prisma.blockchainTransaction.count({
      where: { companyId: f.a.companyId, kind: "TREASURY_DEPOSIT" },
    }),
    0,
  );
  assert.equal(
    await f.db.prisma.treasuryBalanceObservation.count({ where: { companyId: f.a.companyId } }),
    0,
  );
  assert.equal(
    (await f.db.prisma.treasury.findUniqueOrThrow({ where: { id: f.a.treasury.id } }))
      .depositCheckpoint,
    "successor-checkpoint",
  );
});
