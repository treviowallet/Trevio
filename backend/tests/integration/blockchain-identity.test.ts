import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createDatabase } from "../../src/plugins/database.js";
import {
  recordObservedDeposit,
  transactionRepository,
  type DepositObservation,
} from "../../src/modules/transactions/repository.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture, type CompanyFixture } from "../support/fixtures.js";

function setup() {
  return createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
}
function observation(
  fixture: CompanyFixture,
  signature: string,
  instructionIndex: number,
): DepositObservation {
  return {
    network: "devnet",
    signature,
    instructionIndex,
    tokenMint: fixture.treasury.tokenMint as DepositObservation["tokenMint"],
    amountAtomic: 1_000_000n,
    slot: 123n,
    finalizedAt: new Date("2026-10-07T20:00:00Z"),
    sourceWalletAddress: "fixture-deposit-source",
    destinationWalletAddress: fixture.treasury.walletAddress,
  };
}
function depositData(fixture: CompanyFixture, signature: string, instructionIndex: number) {
  return {
    ...observation(fixture, signature, instructionIndex),
    companyId: fixture.companyId,
    treasuryId: fixture.treasury.id,
    kind: "TREASURY_DEPOSIT" as const,
    status: "FINALIZED" as const,
  };
}
function paymentData(fixture: CompanyFixture, signature: string) {
  return {
    companyId: fixture.companyId,
    treasuryId: fixture.treasury.id,
    expenseId: fixture.expense.id,
    kind: "EXPENSE_PAYMENT" as const,
    signature,
    tokenMint: fixture.treasury.tokenMint,
    signedTransaction: "fixture-signed-bytes",
    recentBlockhash: "fixture-blockhash",
    lastValidBlockHeight: 100n,
    sourceWalletAddress: fixture.treasury.walletAddress,
    destinationWalletAddress: "fixture-recipient",
    amountAtomic: 1_000_000n,
  };
}

test("multiple instructions with one signature persist individual deposits, including distinct Treasuries and companies", async (t) => {
  const database = setup();
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const signature = randomUUID();
  const first = await database.prisma.blockchainTransaction.create({
    data: depositData(a, signature, 0),
  });
  const second = await database.prisma.blockchainTransaction.create({
    data: { ...depositData(a, signature, 1), amountAtomic: 2_000_000n },
  });
  // Treasury is part of identity even with network/signature/index in common.
  const third = await database.prisma.blockchainTransaction.create({
    data: depositData(b, signature, 0),
  });
  const secondTreasury = await database.prisma.$transaction(async (tx) => {
    const id = randomUUID();
    const reference = `fixture:${id}`;
    const treasury = await tx.treasury.create({
      data: {
        id,
        companyId: a.companyId,
        name: "Second treasury",
        walletAddress: randomUUID(),
        tokenMint: a.treasury.tokenMint,
        signerReference: reference,
      },
    });
    await tx.treasurySigner.create({
      data: { companyId: a.companyId, treasuryId: id, reference, encryptedEnvelope: {} },
    });
    return treasury;
  });
  const fourth = await database.prisma.blockchainTransaction.create({
    data: depositData({ ...a, treasury: secondTreasury }, signature, 0),
  });
  assert.equal(new Set([first.id, second.id, third.id, fourth.id]).size, 4);
  const rows = await database.prisma.blockchainTransaction.findMany({
    where: { network: "devnet", signature },
    orderBy: { instructionIndex: "asc" },
  });
  assert.equal(rows.length, 4);
  assert.equal(
    rows.reduce((sum, row) => sum + row.amountAtomic, 0n),
    5_000_000n,
  );
  await assert.rejects(
    database.prisma.blockchainTransaction.create({ data: depositData(a, signature, 0) }),
    { code: "P2002" },
  );
  const repository = transactionRepository(database.prisma);
  assert.equal(await repository.findPayment(a.companyId, { network: "devnet", signature }), null);
  assert.equal(
    (
      await repository.findDeposit(a.companyId, {
        network: "devnet",
        signature,
        instructionIndex: 1,
        treasuryId: a.treasury.id,
      })
    )?.id,
    second.id,
  );
  assert.equal(
    await repository.findDeposit(a.companyId, {
      network: "devnet",
      signature,
      instructionIndex: 0,
      treasuryId: b.treasury.id,
    }),
    null,
  );
});

test("payment signature stays unique across company, treasury, type and status while deposits use a separate identity", async (t) => {
  const database = setup();
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const signature = randomUUID();
  const payment = await database.prisma.blockchainTransaction.create({
    data: paymentData(a, signature),
  });
  await database.prisma.blockchainTransaction.update({
    where: { id: payment.id },
    data: { status: "EXPIRED" },
  });
  await assert.rejects(
    database.prisma.blockchainTransaction.create({ data: paymentData(b, signature) }),
    { code: "P2002" },
  );
  await assert.rejects(
    database.prisma.blockchainTransaction.create({
      data: {
        ...paymentData(a, signature),
        kind: "SANDBOX_TOPUP",
        expenseId: null,
        topUpOrderId: a.order.id,
      },
    }),
    { code: "P2002" },
  );
  const deposit = await database.prisma.blockchainTransaction.create({
    data: depositData(a, signature, 0),
  });
  const repository = transactionRepository(database.prisma);
  assert.equal(
    (await repository.findPayment(a.companyId, { network: "devnet", signature }))?.id,
    payment.id,
  );
  assert.equal(
    (
      await repository.findDeposit(a.companyId, {
        network: "devnet",
        signature,
        instructionIndex: 0,
        treasuryId: a.treasury.id,
      })
    )?.id,
    deposit.id,
  );
  assert.equal(await repository.findPayment(b.companyId, { network: "devnet", signature }), null);
  // Unexpected extra properties never replace the separately supplied company scope.
  assert.equal(
    await repository.findPayment(b.companyId, {
      network: "devnet",
      signature,
      companyId: a.companyId,
    } as Parameters<typeof repository.findPayment>[1]),
    null,
  );
  // The identity includes network; no global signature-only exclusion.
  const differentNetwork = await database.prisma.blockchainTransaction.create({
    data: { ...paymentData(b, signature), network: "fixture-other-network" },
  });
  assert.notEqual(differentNetwork.id, payment.id);
});

test("direct SQL cannot store a deposit without nonnegative instruction index and finality", async (t) => {
  const database = setup();
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const sql =
    "INSERT INTO trevio.blockchain_transactions(company_id,treasury_id,kind,token_mint,signature,instruction_index,source_wallet_address,destination_wallet_address,amount_atomic,status,slot,finalized_at) VALUES($1,$2,'TREASURY_DEPOSIT',$3,$4,$5,'source',$6,1,$7,123,$8)";
  for (const [index, status, at] of [
    [null, "FINALIZED", new Date()],
    [-1, "FINALIZED", new Date()],
    [0, "PREPARED", null],
  ] as const) {
    await assert.rejects(
      database.pool.query(sql, [
        a.companyId,
        a.treasury.id,
        a.treasury.tokenMint,
        randomUUID(),
        index,
        a.treasury.walletAddress,
        status,
        at,
      ]),
      (error: unknown) => {
        assert.equal((error as { code: string; constraint: string }).code, "23514");
        assert.equal(
          (error as { constraint: string }).constraint,
          "blockchain_deposit_instruction_finality_check",
        );
        return true;
      },
    );
  }
});

test("concurrent deposit replays recover the same row without aborted transactions or updates", async (t) => {
  const database = setup();
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const input = observation(a, randomUUID(), 0);
  const scope = { companyId: a.companyId, treasuryId: a.treasury.id };
  // Independent PostgreSQL sessions race on the same identity.
  const [one, two] = await Promise.all([
    database.prisma.$transaction((tx) => recordObservedDeposit(tx, scope, input)),
    database.prisma.$transaction((tx) => recordObservedDeposit(tx, scope, input)),
  ]);
  assert.equal(one.id, two.id);
  assert.equal(
    await database.prisma.blockchainTransaction.count({
      where: {
        companyId: a.companyId,
        signature: input.signature,
        instructionIndex: 0,
        treasuryId: a.treasury.id,
      },
    }),
    1,
  );
  const later = await database.prisma.$transaction((tx) =>
    recordObservedDeposit(tx, scope, {
      ...input,
      finalizedAt: new Date(input.finalizedAt.getTime() + 1000),
    }),
  );
  assert.equal(later.finalizedAt!.getTime(), one.finalizedAt!.getTime());
  assert.equal(later.updatedAt.getTime(), one.updatedAt.getTime());
  await assert.rejects(
    database.prisma.$transaction((tx) =>
      recordObservedDeposit(tx, scope, { ...input, amountAtomic: 2n }),
    ),
    { code: "DEPOSIT_OBSERVATION_CONFLICT", statusCode: 409 },
  );
  assert.equal(
    (await database.prisma.blockchainTransaction.findUniqueOrThrow({ where: { id: one.id } }))
      .amountAtomic,
    input.amountAtomic,
  );
});

test("deposit persistence keeps scope/mint/destination and instruction validation", async (t) => {
  const database = setup();
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const input = observation(a, randomUUID(), 0);
  const scope = { companyId: a.companyId, treasuryId: a.treasury.id };
  await assert.rejects(
    database.prisma.$transaction((tx) =>
      recordObservedDeposit(tx, { ...scope, companyId: b.companyId }, input),
    ),
    { statusCode: 404 },
  );
  await assert.rejects(
    database.prisma.$transaction((tx) =>
      recordObservedDeposit(tx, scope, {
        ...input,
        destinationWalletAddress: b.treasury.walletAddress,
      }),
    ),
    { statusCode: 404 },
  );
  await assert.rejects(
    database.prisma.$transaction((tx) =>
      recordObservedDeposit(tx, scope, { ...input, instructionIndex: -1 }),
    ),
    { code: "INVALID_DEPOSIT_OBSERVATION" },
  );
});
