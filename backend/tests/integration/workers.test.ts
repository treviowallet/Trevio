import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  getBase58Decoder,
  createKeyPairSignerFromPrivateKeyBytes,
  getTransactionDecoder,
  getSignatureFromTransaction,
} from "@solana/kit";
import { createSolanaContext } from "../../src/gateways/solana/rpc.js";
import { createSolanaPaymentGateway } from "../../src/gateways/solana/payments.js";
import { rpcFixture, encodedAccount, tokenAccount } from "../support/solana.js";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import type { PaymentGateway, TransferStatus } from "../../src/gateways/payments.js";
import { expenseService } from "../../src/modules/expenses/service.js";
import { expenseCreateSchema } from "../../src/modules/expenses/schemas.js";
import {
  createProtectedWallet,
  treasurySecretContext,
} from "../../src/modules/treasuries/signers.js";
import {
  claimPayment,
  assertPaymentLease,
  finishPaymentLease,
  LeaseLost,
} from "../../src/modules/workers/leases.js";
import { runPaymentRound } from "../../src/modules/workers/round.js";
import { runExpensePayment } from "../../src/modules/workers/payment.js";
import { RoundDeadline } from "../../src/modules/workers/deadline.js";
import { enqueueInvitation } from "../../src/modules/invitations/service.js";
import { treasuryService } from "../../src/modules/treasuries/service.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { observeTestBalance } from "../support/financial-fixtures.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";

const recipient = (await createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(32).fill(49)))
  .address;
const blockhash = getBase58Decoder().decode(new Uint8Array(32).fill(31));
async function setup(
  t: { after: (fn: () => Promise<void>) => void },
  expenses = 1,
  clock?: () => Date,
) {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  // Integration files run sequentially. Isolate this round from prior fabricated
  // queues in this explicitly guarded local test database; no runtime DB access.
  await database.prisma.paymentJob.updateMany({
    data: {
      status: "WAITING",
      nextRunAt: new Date("2100-01-01"),
      leaseToken: null,
      leaseUntil: null,
    },
  });
  await database.prisma.outboxMessage.updateMany({
    data: {
      status: "WAITING",
      nextRunAt: new Date("2100-01-01"),
      leaseToken: null,
      leaseUntil: null,
    },
  });
  const a = await companyFixture(database.prisma);
  const wallet = await createProtectedWallet(
    testEnvironment.TREASURY_KEY_ENCRYPTION_KEY,
    treasurySecretContext(a.companyId, a.treasury.id, a.treasury.signerReference),
  );
  await database.prisma.$transaction(async (tx) => {
    await tx.treasury.update({
      where: { id: a.treasury.id },
      data: { walletAddress: wallet.walletAddress },
    });
    await tx.treasurySigner.updateMany({
      where: { treasuryId: a.treasury.id },
      data: { encryptedEnvelope: wallet.encryptedEnvelope },
    });
    await tx.employee.update({
      where: { id: a.employee.id },
      data: { status: "ACTIVE", authUserId: randomUUID() },
    });
  });
  await observeTestBalance(database.prisma, a, 100_000_000n, new Date());
  const scope = {
    companyId: a.companyId,
    actorUserId: a.authUserId,
    membershipId: a.membership.id,
    role: "ADMIN" as const,
  };
  const created = [];
  for (let i = 0; i < expenses; i++)
    created.push(
      await expenseService(database.prisma, testEnvironment, clock).create(
        scope,
        randomUUID(),
        expenseCreateSchema.parse({
          spendingAccountId: a.account.id,
          categoryId: a.category.id,
          amount: "10",
          recipientWalletAddress: recipient,
        }),
      ),
    );
  let prepares = 0;
  let status: TransferStatus = { status: "PENDING" };
  const broadcasts: string[] = [];
  const gateway: PaymentGateway = {
    async prepareTransfer(input, signer, signal) {
      signal.throwIfAborted();
      assert.equal(signer.address, wallet.walletAddress);
      prepares++;
      return {
        ...input,
        signature: getBase58Decoder().decode(randomBytes(64)),
        signedTransaction: Buffer.from(`fake signed transfer ${prepares}`).toString("base64"),
        recentBlockhash: blockhash,
        lastValidBlockHeight: 200n,
        sourceTokenAccountAddress: signer.address,
        destinationTokenAccountAddress: recipient,
        instructionIndex: 1,
      };
    },
    async broadcast(attempt, signal) {
      signal.throwIfAborted();
      const persisted = await database.prisma.blockchainTransaction.findUniqueOrThrow({
        where: { id: attempt.id },
      });
      assert.equal(
        persisted.signedTransaction,
        attempt.signedTransaction,
        "broadcast only persisted bytes after commit",
      );
      broadcasts.push(attempt.signature);
    },
    async getTransferStatus(attempt, signal) {
      signal.throwIfAborted();
      assert(attempt.id);
      return status;
    },
  };
  return {
    database,
    a,
    scope,
    created,
    gateway,
    broadcasts,
    prepares: () => prepares,
    setStatus: (next: TransferStatus) => {
      status = next;
    },
  };
}
async function due(prisma: ReturnType<typeof createDatabase>["prisma"], companyId: string) {
  await prisma.paymentJob.updateMany({
    where: { companyId, status: "WAITING" },
    data: { nextRunAt: new Date(0) },
  });
}

test("company suspension before signing cancels and releases an unsigned expense", async (t) => {
  const { database, a, gateway, prepares, created } = await setup(t);
  await database.prisma.company.update({
    where: { id: a.companyId },
    data: { accessStatus: "SUSPENDED", accessVersion: { increment: 1 } },
  });
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(prepares(), 0);
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: created[0].resourceId! } }))
      .status,
    "CANCELLED",
  );
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId! },
      })
    ).status,
    "RELEASED",
  );
});

test("suspended company cannot provision or deliver new invitations, while jobs remain recoverable", async (t) => {
  const { database, a, scope } = await setup(t, 0);
  await treasuryService(database.prisma, testEnvironment).create(
    scope,
    { name: "Not yet provisioned" },
    randomUUID(),
  );
  await database.prisma.$transaction(async (tx) => {
    const employee = await tx.employee.create({
      data: { companyId: a.companyId, name: "Pending invitee", email: "blocked@example.test" },
    });
    await enqueueInvitation(tx, testEnvironment, employee, new Date(), a.authUserId);
  });
  await database.prisma.company.update({
    where: { id: a.companyId },
    data: { accessStatus: "SUSPENDED", accessVersion: { increment: 1 } },
  });
  let effects = 0;
  const dependencies = {
    mailer: {
      async send() {
        effects++;
      },
    },
    provisioning: {
      gateway: {
        async provision() {
          effects++;
          throw new Error("Must not provision");
        },
      },
    },
  };
  await runPaymentRound(database.prisma, testEnvironment, dependencies);
  await runPaymentRound(database.prisma, testEnvironment, dependencies);
  assert.equal(effects, 0);
  assert.equal(
    await database.prisma.outboxMessage.count({
      where: { companyId: a.companyId, status: "WAITING" },
    }),
    2,
  );
});

test("suspension during preparation fences persistence and company suspension blocks retransmission while reconciliation continues", async (t) => {
  const { database, a, gateway, broadcasts, setStatus, created } = await setup(t);
  const changed: PaymentGateway = {
    ...gateway,
    async prepareTransfer(...args) {
      const result = await gateway.prepareTransfer(...args);
      await database.prisma.company.update({
        where: { id: a.companyId },
        data: { accessStatus: "SUSPENDED", accessVersion: { increment: 1 } },
      });
      return result;
    },
  };
  await runPaymentRound(database.prisma, testEnvironment, { gateway: changed });
  assert.equal(
    await database.prisma.blockchainTransaction.count({ where: { companyId: a.companyId } }),
    0,
  );
  assert.equal(broadcasts.length, 0);
  await database.prisma.company.update({
    where: { id: a.companyId },
    data: { accessStatus: "APPROVED", accessVersion: { increment: 1 } },
  });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(broadcasts.length, 1);
  await database.prisma.company.update({
    where: { id: a.companyId },
    data: { accessStatus: "SUSPENDED", accessVersion: { increment: 1 } },
  });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(broadcasts.length, 1);
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId! },
      })
    ).status,
    "ACTIVE",
  );
  setStatus({ status: "FINALIZED", slot: 150n, finalizedAt: new Date() });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: created[0].resourceId! } }))
      .status,
    "CONFIRMED",
  );
  assert.equal(broadcasts.length, 1);
});

test("real SDK gateway broadcasts only committed bytes and reconciles the same PostgreSQL attempt after restart", async (t) => {
  const { database, a, created } = await setup(t);
  const treasury = await database.prisma.treasury.findUniqueOrThrow({
    where: { id: a.treasury.id },
  });
  const helper = createSolanaContext(testEnvironment);
  const source = await helper.tokenAddress(treasury.walletAddress);
  const destination = await helper.tokenAddress(recipient);
  let finalized = false;
  let sends = 0;
  const fixture = rpcFixture(async (c) => {
    if (c.method === "getAccountInfo" && c.params[0] === treasury.walletAddress)
      return {
        context: { slot: 125 },
        value: encodedAccount(new Uint8Array(), "11111111111111111111111111111111", 10000000),
      };
    if (c.method === "getAccountInfo" && c.params[0] === source.ata)
      return {
        context: { slot: 125 },
        value: tokenAccount(treasury.walletAddress, { amount: 100000000n }),
      };
    if (c.method === "getAccountInfo" && c.params[0] === destination.ata)
      return { context: { slot: 125 }, value: null };
    if (c.method === "getLatestBlockhash")
      return { context: { slot: 125 }, value: { blockhash, lastValidBlockHeight: 200 } };
    if (c.method === "getFeeForMessage") return { context: { slot: 125 }, value: 5000 };
    if (c.method === "getSignatureStatuses")
      return {
        context: { slot: 125 },
        value: [
          finalized
            ? { slot: 124, err: null, confirmationStatus: "finalized", confirmations: null }
            : null,
        ],
      };
    if (c.method === "getBlockHeight") return 150;
    if (c.method === "isBlockhashValid") return { context: { slot: 125 }, value: true };
    if (c.method === "getBlockTime") return 1700000000;
    if (c.method === "sendTransaction") {
      const persisted = await database.prisma.blockchainTransaction.findFirstOrThrow({
        where: { companyId: a.companyId, expenseId: created[0].resourceId },
      });
      assert.equal(c.params[0], persisted.signedTransaction, "commit precedes RPC submission");
      sends++;
      return getSignatureFromTransaction(
        getTransactionDecoder().decode(Buffer.from(c.params[0] as string, "base64")),
      );
    }
    return undefined;
  });
  const gateway = createSolanaPaymentGateway(
    testEnvironment,
    createSolanaContext(testEnvironment, fixture),
  );
  const first = await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(first.pending, 1);
  assert.equal(sends, 1);
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, {
    gateway: createSolanaPaymentGateway(
      testEnvironment,
      createSolanaContext(testEnvironment, fixture),
    ),
  });
  assert.equal(sends, 2);
  finalized = true;
  await due(database.prisma, a.companyId);
  const last = await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(last.completed, 1);
  assert.equal(sends, 2);
  assert.equal(
    await database.prisma.blockchainTransaction.count({ where: { companyId: a.companyId } }),
    1,
  );
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: created[0].resourceId! } }))
      .status,
    "CONFIRMED",
  );
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId },
      })
    ).status,
    "CONSUMED",
  );
});

test("new payment is immediately claimable by PostgreSQL when the API clock is ten seconds ahead", async (t) => {
  const { database, created } = await setup(t, 1, () => new Date(Date.now() + 10000));
  assert.equal(created[0].responseStatus, 202);
  const lease = await claimPayment(database.prisma, testEnvironment.WORKER_LEASE_MS);
  assert.ok(lease);
  assert.equal(lease.expenseId, created[0].resourceId);
});

test("round resumes provisioning, invitation and synchronization outboxes through bounded handlers without starving existing financial attempts", async (t) => {
  const { database, a, scope, gateway } = await setup(t, 0);
  const created = await treasuryService(database.prisma, testEnvironment).create(
    scope,
    { name: "Provisioned by worker" },
    randomUUID(),
  );
  const treasuryId = created.resourceId!;
  await database.prisma.$transaction(async (tx) => {
    const employee = await tx.employee.create({
      data: { companyId: a.companyId, name: "Outbox invitee", email: "outbox@example.test" },
    });
    await enqueueInvitation(tx, testEnvironment, employee, new Date(), a.authUserId);
    await tx.outboxMessage.create({
      data: {
        companyId: a.companyId,
        kind: "TREASURY_SYNC",
        nextRunAt: new Date(0),
        deduplicationKey: treasuryId,
        payload: { treasuryId },
      },
    });
  });
  const called: string[] = [];
  const dependencies = {
    gateway,
    sync: async (
      lease: { id: string; companyId: string; leaseToken: string },
      signal: AbortSignal,
    ) => {
      signal.throwIfAborted();
      called.push("sync");
      const changed = await database.prisma
        .$executeRaw`UPDATE trevio.outbox_messages SET status='DONE',lease_token=NULL,lease_until=NULL WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp()`;
      assert.equal(changed, 1);
      return { status: "DONE" };
    },
    provisioning: {
      gateway: {
        async provision(
          input: { walletAddress: string; network: "devnet"; tokenMint: string },
          signers: { feePayer: { address: string } },
          signal?: AbortSignal,
        ) {
          signal?.throwIfAborted();
          called.push("provision");
          return {
            ...input,
            status: "READY" as const,
            tokenAccountAddress: recipient,
            feePayerAddress: signers.feePayer.address,
            feePayerLamports: 10_000_000n,
            requiredFeeLamports: 5000n,
          };
        },
      },
    },
    mailer: {
      async send(_message: unknown, signal: AbortSignal) {
        signal.throwIfAborted();
        called.push("mail");
      },
    },
  };
  for (let i = 0; i < 3; i++) {
    const result = await runPaymentRound(database.prisma, testEnvironment, dependencies);
    assert.equal(result.outboxJobs, 1, "at most one outbox effect per invocation");
    assert.equal(result.completed, 1);
  }
  assert.deepEqual(called, ["sync", "provision", "mail"]);
  assert.equal(
    (await database.prisma.treasury.findUniqueOrThrow({ where: { id: treasuryId } })).status,
    "ACTIVE",
  );
  assert.equal(
    await database.prisma.outboxMessage.count({
      where: { companyId: a.companyId, status: "DONE" },
    }),
    3,
  );
  // Contract-only sync handler above does not claim a real RPC balance observation.
  assert.equal(
    await database.prisma.treasuryBalanceObservation.count({ where: { treasuryId } }),
    0,
  );
});

test("overlapping rounds with one job yield one preparation and one active attempt", async (t) => {
  const { database, gateway, prepares, a } = await setup(t);
  const other = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => other.close());
  const reports = await Promise.all([
    runPaymentRound(database.prisma, testEnvironment, { gateway }),
    runPaymentRound(other.prisma, testEnvironment, { gateway }),
  ]);
  assert.equal(
    reports.reduce((sum, report) => sum + report.paymentJobs, 0),
    1,
  );
  assert.equal(prepares(), 1);
  assert.equal(
    await database.prisma.blockchainTransaction.count({ where: { companyId: a.companyId } }),
    1,
  );
});

test("only conclusive expiry permits another attempt in the same job; unknown at operational limit enters intervention without release", async (t) => {
  const { database, a, gateway, prepares, setStatus, created } = await setup(t);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  const first = await database.prisma.blockchainTransaction.findFirstOrThrow({
    where: { companyId: a.companyId },
  });
  const job = await database.prisma.paymentJob.findFirstOrThrow({
    where: { companyId: a.companyId },
  });
  // Malformed expiry proof or an absence in a recent cache cannot expire it.
  setStatus({
    status: "EXPIRED",
    historicalSearch: true,
    signatureAbsent: true,
    finalizedBlockHeight: 200n,
  });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(
    (await database.prisma.blockchainTransaction.findUniqueOrThrow({ where: { id: first.id } }))
      .status,
    "SUBMITTED",
  );
  assert.equal(prepares(), 1);
  setStatus({ status: "UNKNOWN" });
  await database.prisma.paymentJob.update({
    where: { id: job.id },
    data: { attempts: 12, nextRunAt: new Date(0) },
  });
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(
    (await database.prisma.paymentJob.findUniqueOrThrow({ where: { id: job.id } })).status,
    "INTERVENTION",
  );
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId! },
      })
    ).status,
    "ACTIVE",
  );
  // Operator resumes the SAME job, preserving paid/attempt history and reservation.
  await database.prisma.paymentJob.update({
    where: { id: job.id },
    data: { status: "WAITING", nextRunAt: new Date(0) },
  });
  setStatus({
    status: "EXPIRED",
    historicalSearch: true,
    signatureAbsent: true,
    finalizedBlockHeight: 201n,
  });
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(
    (await database.prisma.blockchainTransaction.findUniqueOrThrow({ where: { id: first.id } }))
      .status,
    "EXPIRED",
  );
  assert.equal(prepares(), 1);
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId! },
      })
    ).status,
    "ACTIVE",
  );
  // Explicit test-only reconciled observation, emulating the upcoming scanner.
  await database.prisma.treasuryBalanceObservation.updateMany({
    where: { treasuryId: a.treasury.id },
    data: { attemptVersion: 1, observedAt: new Date() },
  });
  setStatus({ status: "PENDING" });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(prepares(), 2);
  const attempts = await database.prisma.blockchainTransaction.findMany({
    where: { companyId: a.companyId },
  });
  assert.equal(attempts.length, 2);
  assert.equal(new Set(attempts.map((attempt) => attempt.signature)).size, 2);
  assert.equal(
    await database.prisma.paymentJob.count({ where: { expenseId: created[0].resourceId! } }),
    1,
  );
});

test("historical finalized success wins after blockhash lifetime and lease loss during confirmation fences old settlement", async (t) => {
  const { database, a, gateway, setStatus, prepares, created } = await setup(t);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  const original = await database.prisma.blockchainTransaction.findFirstOrThrow({
    where: { companyId: a.companyId },
  });
  await due(database.prisma, a.companyId);
  const lease = await claimPayment(database.prisma, 60000);
  assert(lease);
  setStatus({ status: "FINALIZED", slot: 300n, finalizedAt: new Date() });
  const changed: PaymentGateway = {
    ...gateway,
    async getTransferStatus(...args) {
      const result = await gateway.getTransferStatus(...args);
      await database.prisma.paymentJob.update({
        where: { id: lease.id },
        data: { leaseToken: randomUUID() },
      });
      return result;
    },
  };
  assert.equal(
    await runExpensePayment(
      database.prisma,
      testEnvironment,
      { gateway: changed },
      lease,
      new RoundDeadline(20000),
    ),
    "FENCED",
  );
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId! },
      })
    ).status,
    "ACTIVE",
  );
  assert.equal(
    (await database.prisma.blockchainTransaction.findUniqueOrThrow({ where: { id: original.id } }))
      .status,
    "SUBMITTED",
  );
  await database.prisma.paymentJob.update({
    where: { id: lease.id },
    data: { leaseUntil: new Date(0) },
  });
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(prepares(), 1);
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: created[0].resourceId! } }))
      .status,
    "CONFIRMED",
  );
});

test("one SMTP outbox uses bounded round time after financial reconciliation; failing delivery remains recoverable without timers", async (t) => {
  const { database, a, gateway, setStatus } = await setup(t);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  setStatus({ status: "FINALIZED", slot: 150n, finalizedAt: new Date() });
  const invitations = await database.prisma.$transaction(async (tx) => {
    const result = [];
    for (let i = 0; i < 2; i++) {
      const employee = await tx.employee.create({
        data: {
          companyId: a.companyId,
          name: "Invitee",
          email: `invitee${i}@example.test`,
          activePolicyId: a.policy.id,
        },
      });
      result.push(await enqueueInvitation(tx, testEnvironment, employee, new Date(), a.authUserId));
    }
    return result;
  });
  const events: string[] = [];
  const reconciler: PaymentGateway = {
    ...gateway,
    async getTransferStatus(...args) {
      events.push("financial");
      return gateway.getTransferStatus(...args);
    },
  };
  let now = 0;
  await due(database.prisma, a.companyId);
  const report = await runPaymentRound(
    database.prisma,
    { ...testEnvironment, WORKER_BATCH_SIZE: 2, WORKER_BUDGET_MS: 2000 },
    {
      gateway: reconciler,
      monotonicClock: () => now,
      mailer: {
        async send(_message, signal) {
          events.push("mail");
          assert(!signal.aborted);
          now += 1700;
          throw new Error("smtp-credentials-secret-sentinel");
        },
      },
    },
  );
  assert.deepEqual(events, ["financial", "mail"]);
  assert.equal(report.paymentJobs, 1);
  assert.equal(report.outboxJobs, 1);
  const outboxes = await database.prisma.outboxMessage.findMany({
    where: { companyId: a.companyId, kind: "INVITATION_DELIVERY" },
  });
  assert.equal(outboxes.filter((row) => row.status === "WAITING").length, 1);
  assert.equal(outboxes.filter((row) => row.status === "READY").length, 1);
  const pending = outboxes.find((row) => row.status === "WAITING")!;
  assert.equal(pending.lastError, "INVITATION_DELIVERY_PENDING");
  await database.prisma.outboxMessage.updateMany({
    where: { id: { in: outboxes.map((row) => row.id) } },
    data: { nextRunAt: new Date(0) },
  });
  let sent = 0;
  const next = await runPaymentRound(database.prisma, testEnvironment, {
    mailer: {
      async send() {
        sent++;
      },
    },
  });
  assert.equal(next.outboxJobs, 1);
  assert.equal(sent, 1);
  assert.equal(
    await database.prisma.invitation.count({
      where: { id: { in: invitations.map((invite) => invite.id) }, status: "PENDING" },
    }),
    2,
  );
});

test("internal HTTP rejects ADMIN JWT, missing/invalid secret and financial input; real secret runs a bounded round with sanitized metrics", async (t) => {
  const { database, a, gateway, prepares } = await setup(t);
  const logs: string[] = [];
  const app = buildApp({
    env: testEnvironment,
    database,
    auth: fakeAuthGateway(),
    worker: { gateway },
    logger: {
      level: "info",
      stream: {
        write(line) {
          logs.push(line);
        },
      },
    },
  });
  t.after(() => app.close());
  const url = "/internal/workers/payments/run";
  for (const headers of [{}, authHeaders(a.authUserId), { authorization: "Bearer wrong" }])
    assert.equal((await app.inject({ method: "POST", url, headers, payload: {} })).statusCode, 401);
  assert.equal(prepares(), 0);
  const headers = { authorization: `Bearer ${testEnvironment.WORKER_SECRET}` };
  assert.equal(
    (await app.inject({ method: "POST", url, headers, payload: { amount: "100" } })).statusCode,
    400,
  );
  const response = await app.inject({ method: "POST", url, headers, payload: {} });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().paymentJobs, 1);
  assert.equal(prepares(), 1);
  assert(!response.body.includes("signedTransaction"));
  assert(!logs.join("").includes(testEnvironment.WORKER_SECRET));
  assert(!logs.join("").includes("fake signed transfer"));
});

test("SKIP LOCKED claims distinct jobs, overlapping rounds prepare one attempt, expired lease is recovered and former owner cannot update", async (t) => {
  const { database, a, gateway, prepares } = await setup(t, 2);
  const other = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => other.close());
  const leases = await Promise.all([
    claimPayment(database.prisma, 60000),
    claimPayment(other.prisma, 60000),
  ]);
  assert(leases[0] && leases[1]);
  assert.notEqual(leases[0].id, leases[1].id);
  assert.notEqual(leases[0].leaseToken, leases[1].leaseToken);
  await database.prisma.paymentJob.update({
    where: { id: leases[0].id },
    data: { leaseUntil: new Date(0) },
  });
  const recovered = await claimPayment(other.prisma, 60000);
  assert(recovered);
  assert.equal(recovered.id, leases[0].id);
  assert(recovered.recovered);
  await assert.rejects(
    database.prisma.$transaction((tx) => assertPaymentLease(tx, leases[0]!)),
    LeaseLost,
  );
  await assert.rejects(
    database.prisma.$transaction((tx) => finishPaymentLease(tx, leases[0]!, "DONE", null)),
    LeaseLost,
  );
  await database.prisma.paymentJob.updateMany({
    where: { companyId: a.companyId },
    data: { status: "READY", leaseToken: null, leaseUntil: null },
  });
  const reports = await Promise.all([
    runPaymentRound(database.prisma, { ...testEnvironment, WORKER_BATCH_SIZE: 1 }, { gateway }),
    runPaymentRound(other.prisma, { ...testEnvironment, WORKER_BATCH_SIZE: 1 }, { gateway }),
  ]);
  assert.equal(
    reports.reduce((sum, report) => sum + report.paymentJobs, 0),
    2,
  );
  assert(prepares() <= 2);
  const attempts = await database.prisma.blockchainTransaction.findMany({
    where: { companyId: a.companyId, kind: "EXPENSE_PAYMENT" },
  });
  assert.equal(new Set(attempts.map((attempt) => attempt.expenseId)).size, attempts.length);
});

test("fake monotonic deadline persists a prepared attempt and nextRunAt before stopping, then resumes the same signature", async (t) => {
  const { database, a, gateway, prepares, broadcasts } = await setup(t, 2);
  let clock = 0;
  const paused: PaymentGateway = {
    ...gateway,
    async prepareTransfer(...args) {
      const result = await gateway.prepareTransfer(...args);
      clock = 1600;
      return result;
    },
  };
  const env = { ...testEnvironment, WORKER_BUDGET_MS: 2000 };
  const report = await runPaymentRound(database.prisma, env, {
    gateway: paused,
    monotonicClock: () => clock,
  });
  assert.equal(report.processed, 1);
  assert.equal(prepares(), 1);
  assert.equal(broadcasts.length, 0);
  const attempts = await database.prisma.blockchainTransaction.findMany({
    where: { companyId: a.companyId },
  });
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].status, "PREPARED");
  const job = await database.prisma.paymentJob.findFirstOrThrow({
    where: { expenseId: attempts[0].expenseId },
  });
  assert.equal(job.status, "WAITING");
  assert.equal(job.lastError, "WORKER_DEADLINE");
  assert(job.nextRunAt > new Date());
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, { ...env, WORKER_BATCH_SIZE: 1 }, { gateway });
  assert.equal(prepares(), 1);
  assert.deepEqual(broadcasts, [attempts[0].signature]);
});

test("reevaluation cancels an inactive employee or changed policy/budget before signing, with history and atomic reservation release", async (t) => {
  for (const change of ["employee", "policy", "budget"]) {
    const { database, a, gateway, prepares, created } = await setup(t);
    if (change === "employee")
      await database.prisma.employee.update({
        where: { id: a.employee.id },
        data: { status: "INACTIVE", authorizationEpoch: { increment: 1 } },
      });
    else if (change === "policy")
      await database.prisma.spendingPolicy.update({
        where: { id: a.policy.id },
        data: { version: 2, periodLimitAtomic: 1_000_000n },
      });
    else
      await database.prisma.categoryBudget.update({
        where: { id: a.budget.id },
        data: { status: "INACTIVE" },
      });
    await runPaymentRound(database.prisma, testEnvironment, { gateway });
    assert.equal(prepares(), 0);
    const expense = await database.prisma.expense.findUniqueOrThrow({
      where: { id: created[0].resourceId! },
    });
    assert.equal(expense.status, "CANCELLED");
    assert.equal(
      expense.declineCode,
      change === "employee"
        ? "EMPLOYEE_INACTIVE"
        : change === "policy"
          ? "PERIOD_LIMIT_EXCEEDED"
          : "CATEGORY_BUDGET_INACTIVE",
    );
    assert.equal(
      await database.prisma.expenseEvaluation.count({ where: { expenseId: expense.id } }),
      2,
    );
    assert.equal(
      (
        await database.prisma.expenseReservation.findFirstOrThrow({
          where: { expenseId: expense.id },
        })
      ).status,
      "RELEASED",
    );
    assert.equal(
      (await database.prisma.paymentJob.findFirstOrThrow({ where: { expenseId: expense.id } }))
        .status,
      "DONE",
    );
  }
});

test("lease loss during preparation discards signed bytes without persistence or broadcast; rules changing during preparation also defer safely", async (t) => {
  for (const change of ["lease", "rules"]) {
    const { database, a, gateway, broadcasts } = await setup(t);
    const lease = await claimPayment(database.prisma, 60000);
    assert(lease);
    const changed: PaymentGateway = {
      ...gateway,
      async prepareTransfer(...args) {
        const prepared = await gateway.prepareTransfer(...args);
        if (change === "lease")
          await database.prisma.paymentJob.update({
            where: { id: lease.id },
            data: { leaseToken: randomUUID() },
          });
        else
          await database.prisma.spendingPolicy.update({
            where: { id: a.policy.id },
            data: { version: 2, periodLimitAtomic: 1_000_000n },
          });
        return prepared;
      },
    };
    const result = await runExpensePayment(
      database.prisma,
      testEnvironment,
      { gateway: changed },
      lease,
      new RoundDeadline(20000),
    );
    assert.equal(result, change === "lease" ? "FENCED" : "WAITING");
    assert.equal(
      await database.prisma.blockchainTransaction.count({ where: { companyId: a.companyId } }),
      0,
    );
    assert.equal(broadcasts.length, 0);
    assert.equal(
      (
        await database.prisma.expenseReservation.findFirstOrThrow({
          where: { expenseId: lease.expenseId! },
        })
      ).status,
      "ACTIVE",
    );
  }
});

test("lost broadcast response retries the same persisted signature and finalizes once despite later deactivation; unknown never frees funds", async (t) => {
  const { database, a, gateway, prepares, broadcasts, setStatus, created } = await setup(t);
  const broken: PaymentGateway = {
    ...gateway,
    async broadcast(...args) {
      await gateway.broadcast(...args);
      throw new Error("rpc-timeout-secret-sentinel");
    },
  };
  await runPaymentRound(database.prisma, testEnvironment, { gateway: broken });
  const attempt = await database.prisma.blockchainTransaction.findFirstOrThrow({
    where: { companyId: a.companyId },
  });
  assert.equal(attempt.status, "PREPARED");
  assert.equal(broadcasts.length, 1);
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { status: "INACTIVE" },
  });
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "INACTIVE" },
  });
  setStatus({ status: "UNKNOWN" });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(prepares(), 1);
  assert.equal(broadcasts.length, 1);
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId! },
      })
    ).status,
    "ACTIVE",
  );
  setStatus({ status: "PENDING" });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.deepEqual(broadcasts, [attempt.signature, attempt.signature]);
  setStatus({ status: "FINALIZED", slot: 150n, finalizedAt: new Date() });
  await due(database.prisma, a.companyId);
  await runPaymentRound(database.prisma, testEnvironment, { gateway });
  assert.equal(prepares(), 1);
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: created[0].resourceId! } }))
      .status,
    "CONFIRMED",
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { entityId: created[0].resourceId!, action: "EXPENSE_CONFIRMED" },
    }),
    1,
  );
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: created[0].resourceId! },
      })
    ).status,
    "CONSUMED",
  );
});
