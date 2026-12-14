import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { generateKeyPairSigner, getBase58Decoder } from "@solana/kit";
import { createDatabase } from "../../src/plugins/database.js";
import { testEnvironment } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { companyFixture } from "../support/fixtures.js";
import {
  createProtectedWallet,
  fundingSecretContext,
} from "../../src/modules/treasuries/signers.js";
import type { PaymentGateway, TransferStatus } from "../../src/gateways/payments.js";
import { ApiError } from "../../src/plugins/errors.js";
import { runPaymentRound } from "../../src/modules/workers/round.js";
import { buildApp } from "../../src/application.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { resumeTopupDelivery } from "../../src/modules/topups/recovery.js";

async function setup(t: { after(fn: () => Promise<void>): void }) {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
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
  const a = await companyFixture(database.prisma),
    recipient = await generateKeyPairSigner();
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "ACTIVE", walletAddress: recipient.address },
  });
  const paidAt = new Date();
  await database.prisma.topUpOrder.update({
    where: { id: a.order.id },
    data: { status: "PAYMENT_CONFIRMED", paidAt },
  });
  await database.prisma.paymentJob.create({
    data: { companyId: a.companyId, topUpOrderId: a.order.id, nextRunAt: new Date(0) },
  });
  const wallet = await createProtectedWallet(
    testEnvironment.TREASURY_KEY_ENCRYPTION_KEY,
    fundingSecretContext(testEnvironment.SANDBOX_FUNDING_SIGNER_REFERENCE),
  );
  let status: TransferStatus = { status: "PENDING" },
    failure: string | null = null,
    loseResponse = false,
    prepares = 0;
  const broadcasts: string[] = [];
  const gateway: PaymentGateway = {
    async prepareTransfer(input, signer) {
      assert.equal(signer.address, wallet.walletAddress);
      assert.equal(input.destinationWalletAddress, recipient.address);
      if (failure) throw new ApiError(409, failure, "Funding unavailable");
      prepares++;
      return {
        ...input,
        signature: getBase58Decoder().decode(randomBytes(64)),
        signedTransaction: Buffer.from("fake signed sandbox").toString("base64"),
        recentBlockhash: getBase58Decoder().decode(randomBytes(32)),
        lastValidBlockHeight: 200n,
        sourceTokenAccountAddress: wallet.walletAddress,
        destinationTokenAccountAddress: recipient.address,
        instructionIndex: 0,
      };
    },
    async broadcast(attempt) {
      const saved = await database.prisma.blockchainTransaction.findUniqueOrThrow({
        where: { id: attempt.id },
      });
      assert.equal(saved.signedTransaction, attempt.signedTransaction);
      broadcasts.push(attempt.signature);
      if (loseResponse) {
        loseResponse = false;
        throw new Error("Lost response after send");
      }
    },
    async getTransferStatus() {
      return status;
    },
  };
  const dependencies = {
    funding: {
      async load() {
        return wallet;
      },
    },
    fundingGateway: gateway,
  };
  const run = () =>
    runPaymentRound(database.prisma, { ...testEnvironment, WORKER_BATCH_SIZE: 1 }, dependencies);
  const due = () =>
    database.prisma.paymentJob.updateMany({
      where: { topUpOrderId: a.order.id, status: "WAITING" },
      data: { nextRunAt: new Date(0) },
    });
  return {
    database,
    a,
    paidAt,
    dependencies,
    gateway,
    run,
    due,
    broadcasts,
    prepares: () => prepares,
    setStatus: (next: TransferStatus) => {
      status = next;
    },
    setFailure: (next: string | null) => {
      failure = next;
    },
    loseResponse: () => {
      loseResponse = true;
    },
  };
}

test("sandbox worker persists before broadcast, resumes the same signature after lost response, and only finalized completes with paidAt intact", async (t) => {
  const s = await setup(t);
  s.loseResponse();
  await s.run();
  assert.equal(s.prepares(), 1);
  const attempt = await s.database.prisma.blockchainTransaction.findFirstOrThrow({
    where: { topUpOrderId: s.a.order.id },
  });
  assert.equal(attempt.status, "PREPARED");
  s.setStatus({ status: "UNKNOWN" });
  await s.due();
  await s.run();
  assert.equal(s.prepares(), 1);
  assert.equal(s.broadcasts.length, 1);
  s.setStatus({ status: "PENDING" });
  await s.due();
  await s.run();
  assert.deepEqual(s.broadcasts, [attempt.signature, attempt.signature]);
  s.setStatus({ status: "FINALIZED", slot: 500n, finalizedAt: new Date() });
  await s.due();
  assert.equal((await s.run()).completed, 1);
  const order = await s.database.prisma.topUpOrder.findUniqueOrThrow({
    where: { id: s.a.order.id },
  });
  assert.equal(order.status, "COMPLETED");
  assert.equal(order.paidAt?.getTime(), s.paidAt.getTime());
  assert.equal(s.prepares(), 1);
  assert.equal(
    await s.database.prisma.treasuryBalanceObservation.count({
      where: { treasuryId: s.a.treasury.id },
    }),
    0,
  );
  const app = buildApp({
    env: testEnvironment,
    database: createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() }),
    auth: fakeAuthGateway(),
    logger: false,
  });
  t.after(() => app.close());
  const result = await app.inject({
    url: `/topup-orders/${order.id}`,
    headers: authHeaders(s.a.authUserId),
  });
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(result.json().attempts.length, 1);
  assert.equal(result.json().status, "COMPLETED");
  assert.ok(!result.body.includes("signedTransaction"));
  assert.ok(!result.body.includes("encryptedEnvelope"));
  const other = await companyFixture(s.database.prisma);
  assert.equal(
    (await app.inject({ url: `/topup-orders/${order.id}`, headers: authHeaders(other.authUserId) }))
      .statusCode,
    404,
  );
});

test("complete HTTP quote/order/event/worker/poll flow distinguishes refresh from confirmation and never duplicates delivery", async (t) => {
  const s = await setup(t);
  await s.database.prisma.paymentJob.updateMany({
    where: { companyId: s.a.companyId },
    data: { nextRunAt: new Date("2100-01-01") },
  });
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({
    env: { ...testEnvironment, WORKER_BATCH_SIZE: 1 },
    database,
    worker: s.dependencies,
    auth: fakeAuthGateway(),
    logger: false,
  });
  t.after(() => app.close());
  const headers = authHeaders(s.a.authUserId);
  const quote = await app.inject({
    method: "POST",
    url: "/topup-quotes",
    headers,
    payload: { treasuryId: s.a.treasury.id, fiatAmount: "30.00" },
  });
  assert.equal(quote.statusCode, 201);
  const created = await app.inject({
    method: "POST",
    url: "/topup-orders",
    headers: { ...headers, "idempotency-key": "http-sandbox-flow" },
    payload: { quoteId: quote.json().id },
  });
  assert.equal(created.statusCode, 201);
  const id = created.json().id;
  const poll = () => app.inject({ url: `/topup-orders/${id}`, headers });
  assert.equal((await poll()).json().status, "AWAITING_PAYMENT");
  assert.equal(await database.prisma.paymentJob.count({ where: { topUpOrderId: id } }), 0);
  const event = {
    method: "POST" as const,
    url: `/sandbox/topup-orders/${id}/events`,
    headers,
    payload: { eventId: randomUUID(), type: "PAYMENT_CONFIRMED", fiatAmount: "30.00" },
  };
  assert.equal((await app.inject(event)).statusCode, 200);
  assert.equal((await app.inject(event)).statusCode, 200);
  const run = () =>
    app.inject({
      method: "POST",
      url: "/internal/workers/payments/run",
      headers: { authorization: `Bearer ${testEnvironment.WORKER_SECRET}` },
      payload: {},
    });
  assert.equal((await run()).statusCode, 200);
  assert.equal((await poll()).json().status, "DELIVERING");
  s.setStatus({ status: "FINALIZED", slot: 700n, finalizedAt: new Date() });
  await database.prisma.paymentJob.updateMany({
    where: { topUpOrderId: id },
    data: { nextRunAt: new Date(0) },
  });
  assert.equal((await run()).statusCode, 200);
  assert.equal((await poll()).json().status, "COMPLETED");
  assert.equal(s.prepares(), 1);
  assert.equal(
    await database.prisma.blockchainTransaction.count({ where: { topUpOrderId: id } }),
    1,
  );
  assert.equal(await database.prisma.sandboxEvent.count({ where: { topUpOrderId: id } }), 1);
});

test("delivery recovery first reconciles, preserves same order/quote/paidAt and never signs again while pending or unknown", async (t) => {
  const s = await setup(t);
  const scope = {
    companyId: s.a.companyId,
    membershipId: s.a.membership.id,
    actorUserId: s.a.authUserId,
    role: "ADMIN" as const,
  };
  await s.run();
  s.setStatus({ status: "UNKNOWN" });
  await assert.rejects(
    resumeTopupDelivery(s.database.prisma, testEnvironment, scope, s.a.order.id, s.gateway),
  );
  assert.equal(s.prepares(), 1);
  s.setStatus({ status: "PENDING" });
  await resumeTopupDelivery(s.database.prisma, testEnvironment, scope, s.a.order.id, s.gateway);
  await s.run();
  assert.equal(s.prepares(), 1);
  s.setStatus({ status: "FAILED", failureCode: "ONCHAIN_ERROR" });
  await s.due();
  await s.run();
  const result = await resumeTopupDelivery(
    s.database.prisma,
    testEnvironment,
    scope,
    s.a.order.id,
    s.gateway,
  );
  assert.equal(result.status, "PAYMENT_CONFIRMED");
  s.setStatus({ status: "PENDING" });
  await s.run();
  assert.equal(s.prepares(), 2);
  s.setStatus({ status: "FINALIZED", slot: 600n, finalizedAt: new Date(Date.now() - 2000) });
  await resumeTopupDelivery(s.database.prisma, testEnvironment, scope, s.a.order.id, s.gateway);
  const order = await s.database.prisma.topUpOrder.findUniqueOrThrow({
    where: { id: s.a.order.id },
  });
  assert.equal(order.status, "COMPLETED");
  assert.equal(order.quoteId, s.a.quote.id);
  assert.equal(order.providerReference, s.a.order.providerReference);
  assert.equal(order.paidAt?.getTime(), s.paidAt.getTime());
  assert.equal(
    await s.database.prisma.topUpOrder.count({ where: { companyId: s.a.companyId } }),
    1,
  );
  assert.equal(
    await s.database.prisma.blockchainTransaction.count({ where: { topUpOrderId: order.id } }),
    2,
  );
  assert.equal(
    await s.database.prisma.auditEvent.count({
      where: { entityId: order.id, action: "TOPUP_COMPLETED" },
    }),
    1,
  );
});

test("proven sandbox expiry permits a later attempt; lease lost during preparation discards bytes without broadcast", async (t) => {
  const s = await setup(t);
  await s.run();
  s.setStatus({
    status: "EXPIRED",
    historicalSearch: true,
    signatureAbsent: true,
    finalizedBlockHeight: 201n,
  });
  await s.due();
  await s.run();
  assert.equal(
    (await s.database.prisma.topUpOrder.findUniqueOrThrow({ where: { id: s.a.order.id } })).status,
    "PAYMENT_CONFIRMED",
  );
  s.setStatus({ status: "PENDING" });
  const original = s.gateway.prepareTransfer;
  s.gateway.prepareTransfer = async (...args) => {
    const result = await original(...args);
    await s.database.prisma.paymentJob.updateMany({
      where: { topUpOrderId: s.a.order.id },
      data: { leaseToken: "11111111-1111-4111-8111-111111111111" },
    });
    return result;
  };
  await s.due();
  assert.equal((await s.run()).fenced, 1);
  assert.equal(
    await s.database.prisma.blockchainTransaction.count({ where: { topUpOrderId: s.a.order.id } }),
    1,
  );
  assert.equal(s.broadcasts.length, 1);
});

test("insufficient funding USDC or SOL preserves paidAt without signing, fabricated balance or false delivery failure", async (t) => {
  const s = await setup(t);
  for (const code of ["INSUFFICIENT_USDC", "INSUFFICIENT_SOL"]) {
    s.setFailure(code);
    await s.due();
    await s.run();
    const job = await s.database.prisma.paymentJob.findFirstOrThrow({
      where: { topUpOrderId: s.a.order.id },
    });
    assert.equal(job.lastError, code);
    assert.equal(job.status, "WAITING");
    const order = await s.database.prisma.topUpOrder.findUniqueOrThrow({
      where: { id: s.a.order.id },
    });
    assert.equal(order.status, "PAYMENT_CONFIRMED");
    assert.equal(order.paidAt?.getTime(), s.paidAt.getTime());
  }
  assert.equal(s.prepares(), 0);
  assert.equal(s.broadcasts.length, 0);
  assert.equal(
    await s.database.prisma.blockchainTransaction.count({ where: { topUpOrderId: s.a.order.id } }),
    0,
  );
  assert.equal(
    await s.database.prisma.treasuryBalanceObservation.count({
      where: { treasuryId: s.a.treasury.id },
    }),
    0,
  );
});

test("overlapping sandbox rounds prepare one logical payment, and conclusive onchain error preserves the paid order for intervention", async (t) => {
  const s = await setup(t);
  await Promise.all([s.run(), s.run()]);
  assert.equal(s.prepares(), 1);
  s.setStatus({ status: "FAILED", failureCode: "ONCHAIN_ERROR" });
  await s.due();
  await s.run();
  const order = await s.database.prisma.topUpOrder.findUniqueOrThrow({
    where: { id: s.a.order.id },
  });
  assert.equal(order.status, "DELIVERY_FAILED");
  assert.equal(order.paidAt?.getTime(), s.paidAt.getTime());
  assert.equal(
    (await s.database.prisma.paymentJob.findFirstOrThrow({ where: { topUpOrderId: order.id } }))
      .status,
    "INTERVENTION",
  );
});
