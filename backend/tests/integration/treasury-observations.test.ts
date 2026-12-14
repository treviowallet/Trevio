import assert from "node:assert/strict";
import { test } from "node:test";
import { createDatabase } from "../../src/plugins/database.js";
import {
  balanceObservationDto,
  lockTreasury,
  publishBalanceObservation,
  requireUsableBalance,
  type BalanceSnapshot,
} from "../../src/modules/treasuries/observations.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";

test("finalized observations preserve exact amount/slot/time; late, stale, inconclusive and fenced snapshots never free credit", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const scope = { companyId: a.companyId, treasuryId: a.treasury.id };
  const now = new Date("2026-10-07T21:00:00Z");
  const snapshot: BalanceSnapshot = {
    amountAtomic: 123_456_789n,
    slot: 9007199254740993n,
    observedAt: now,
    commitment: "finalized",
    status: "RECONCILED",
    attemptVersion: 0,
  };
  const publish = (input: BalanceSnapshot) =>
    database.prisma.$transaction((tx) => publishBalanceObservation(tx, scope, input, now));
  const usable = (at = now) =>
    database.prisma.$transaction(async (tx) =>
      requireUsableBalance(
        tx,
        await lockTreasury(tx, scope),
        at,
        testEnvironment.BALANCE_MAX_AGE_MS,
      ),
    );
  const first = await publish(snapshot);
  assert.deepEqual(balanceObservationDto(first, now, 30000), {
    amount: "123.456789",
    slot: "9007199254740993",
    observedAt: now.toISOString(),
    status: "RECONCILED",
    stale: false,
  });
  await assert.rejects(usable(), { code: "TREASURY_NOT_OPERATIONAL" });
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "ACTIVE" },
  });
  assert.equal((await usable()).id, first.id);
  assert.equal((await publish(snapshot)).id, first.id);
  await assert.rejects(publish({ ...snapshot, slot: snapshot.slot - 1n }), {
    code: "BALANCE_OBSERVATION_OUTDATED",
  });
  await assert.rejects(publish({ ...snapshot, amountAtomic: 1n }), {
    code: "BALANCE_OBSERVATION_CONFLICT",
  });
  await assert.rejects(usable(new Date(now.getTime() + 30001)), {
    code: "BALANCE_RECONCILIATION_REQUIRED",
  });
  await publish({ ...snapshot, slot: snapshot.slot + 1n, status: "UNRECONCILED" });
  await assert.rejects(usable(), { code: "BALANCE_RECONCILIATION_REQUIRED" });
  // Newer unusable snapshot never falls back to the older positive reconciled one.
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { attemptVersion: { increment: 1 } },
  });
  await assert.rejects(publish({ ...snapshot, slot: snapshot.slot + 2n }), {
    code: "BALANCE_OBSERVATION_FENCED",
  });
  await assert.rejects(publish({ ...snapshot, attemptVersion: 1, amountAtomic: -1n }), {
    code: "INVALID_BALANCE_OBSERVATION",
  });
  await assert.rejects(
    publish({ ...snapshot, attemptVersion: 1, observedAt: new Date(now.getTime() + 1) }),
    { code: "INVALID_BALANCE_OBSERVATION" },
  );
});

test("parallel publication cannot replace newer slot and known unresolved signed attempts force UNRECONCILED", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const scope = { companyId: a.companyId, treasuryId: a.treasury.id };
  const now = new Date();
  const base: BalanceSnapshot = {
    amountAtomic: 1_000_000n,
    slot: 10n,
    observedAt: now,
    commitment: "finalized",
    status: "RECONCILED",
    attemptVersion: 0,
  };
  const results = await Promise.allSettled(
    [11n, 12n].map((slot) =>
      database.prisma.$transaction((tx) =>
        publishBalanceObservation(tx, scope, { ...base, slot }, now),
      ),
    ),
  );
  assert(results.some((r) => r.status === "fulfilled"));
  assert.equal(
    (
      await database.prisma.treasuryBalanceObservation.findFirstOrThrow({
        where: scope,
        orderBy: { slot: "desc" },
      })
    ).slot,
    12n,
  );
  await database.prisma.blockchainTransaction.create({
    data: {
      ...scope,
      expenseId: a.expense.id,
      kind: "EXPENSE_PAYMENT",
      signature: `fake-${a.expense.id}`,
      signedTransaction: "fake-bytes",
      recentBlockhash: "fake-blockhash",
      lastValidBlockHeight: 100n,
      sourceWalletAddress: a.treasury.walletAddress,
      destinationWalletAddress: "fake-recipient",
      amountAtomic: 1_000_000n,
      tokenMint: a.treasury.tokenMint,
    },
  });
  const stored = await database.prisma.$transaction((tx) =>
    publishBalanceObservation(tx, scope, { ...base, slot: 13n }, now),
  );
  assert.equal(stored.status, "UNRECONCILED");
});
