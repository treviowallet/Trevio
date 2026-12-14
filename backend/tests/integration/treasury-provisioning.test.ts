import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import {
  runTreasuryProvisioning,
  type TreasuryProvisioningGateway,
} from "../../src/modules/treasuries/provisioning.js";
import {
  createProtectedWallet,
  fundingSecretContext,
} from "../../src/modules/treasuries/signers.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { getSignatureFromTransaction, getTransactionDecoder } from "@solana/kit";
import { createSolanaContext } from "../../src/gateways/solana/rpc.js";
import { createSolanaProvisioningGateway } from "../../src/gateways/solana/provisioning.js";
import { encodedAccount, rpcFixture, tokenAccount } from "../support/solana.js";

function setup() {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  return { database, app };
}

test("real SDK provisioning with fake RPC preserves database wallet/outbox across missing SOL and pending ATA, activating only after finalized read", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const company = await companyFixture(database.prisma);
  const created = await app.inject({
    method: "POST",
    url: "/treasuries",
    headers: { ...authHeaders(company.authUserId), "idempotency-key": randomUUID() },
    payload: { name: "SDK provisioning" },
  });
  assert.equal(created.statusCode, 201);
  const treasury = created.json();
  const row = await database.prisma.outboxMessage.findUniqueOrThrow({
    where: {
      companyId_kind_deduplicationKey: {
        companyId: company.companyId,
        kind: "TREASURY_PROVISIONING",
        deduplicationKey: treasury.id,
      },
    },
  });
  let sol = 0;
  let finalized = false;
  const rpc = rpcFixture((call) => {
    if (call.method === "getAccountInfo" && call.params[0] === treasury.walletAddress)
      return {
        context: { slot: 125 },
        value: encodedAccount(new Uint8Array(), "11111111111111111111111111111111", sol),
      };
    if (call.method === "getAccountInfo" && call.params[0] !== testEnvironment.USDC_MINT)
      return {
        context: { slot: 125 },
        value: finalized ? tokenAccount(treasury.walletAddress) : null,
      };
    if (call.method === "getLatestBlockhash")
      return {
        context: { slot: 125 },
        value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1000 },
      };
    if (call.method === "getFeeForMessage") return { context: { slot: 125 }, value: 5000 };
    if (call.method === "sendTransaction") {
      const decoded = getTransactionDecoder().decode(
        Buffer.from(call.params[0] as string, "base64"),
      );
      assert.deepEqual(Object.keys(decoded.signatures), [treasury.walletAddress]);
      return getSignatureFromTransaction(decoded);
    }
    return undefined;
  });
  const gateway = createSolanaProvisioningGateway(
    testEnvironment,
    createSolanaContext(testEnvironment, rpc),
  );
  for (let phase = 0; phase < 3; phase++) {
    if (phase === 1) sol = 10000000;
    if (phase === 2) finalized = true;
    const leaseToken = randomUUID();
    await database.prisma
      .$executeRaw`UPDATE trevio.outbox_messages SET status='RUNNING', lease_token=${leaseToken}::uuid, lease_until=clock_timestamp()+interval '60 seconds' WHERE id=${row.id}::uuid`;
    const result = await runTreasuryProvisioning(
      database.prisma,
      testEnvironment,
      { gateway },
      { companyId: company.companyId, outboxId: row.id, leaseToken },
    );
    assert.equal(result.status, phase === 2 ? "DONE" : "WAITING");
    const current = await database.prisma.treasury.findUniqueOrThrow({
      where: { id: treasury.id },
    });
    assert.equal(current.walletAddress, treasury.walletAddress);
    assert.equal(current.status, phase === 2 ? "ACTIVE" : "PROVISIONING_FAILED");
    const outbox = await database.prisma.outboxMessage.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(outbox.attempts, phase + 1);
    assert.equal(
      outbox.lastError,
      phase === 0 ? "INSUFFICIENT_SOL" : phase === 1 ? "ATA_PENDING" : null,
    );
    assert.equal(outbox.leaseToken, null);
  }
  assert.equal(rpc.calls.filter((call) => call.method === "sendTransaction").length, 1);
  assert.equal(
    await database.prisma.treasurySigner.count({
      where: { companyId: company.companyId, treasuryId: treasury.id },
    }),
    1,
  );
  assert.equal(
    await database.prisma.treasuryBalanceObservation.count({
      where: { companyId: company.companyId, treasuryId: treasury.id },
    }),
    0,
  );
});

test("provisioning failure and missing SOL keep the same recoverable wallet/outbox; retry activates only after verified fake success", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const request = {
    method: "POST" as const,
    url: "/treasuries",
    headers: { ...authHeaders(a.authUserId), "idempotency-key": randomUUID() },
    payload: { name: "Provisioning" },
  };
  const created = await app.inject(request);
  assert.equal(created.statusCode, 201);
  const treasury = created.json();
  const message = await database.prisma.outboxMessage.findUniqueOrThrow({
    where: {
      companyId_kind_deduplicationKey: {
        companyId: a.companyId,
        kind: "TREASURY_PROVISIONING",
        deduplicationKey: treasury.id,
      },
    },
  });
  const claim = async () => {
    const leaseToken = randomUUID();
    // This fixture supplies a real database-clock lease; acquisition belongs to task 9.2.
    await database.prisma
      .$executeRaw`UPDATE trevio.outbox_messages SET status='RUNNING', lease_token=${leaseToken}::uuid, lease_until=clock_timestamp()+interval '60 seconds' WHERE id=${message.id}::uuid`;
    return { companyId: a.companyId, outboxId: message.id, leaseToken };
  };
  assert.deepEqual(
    await runTreasuryProvisioning(database.prisma, testEnvironment, {}, await claim()),
    { status: "WAITING" },
  );
  let calls = 0;
  const wallets: string[] = [];
  const gateway: TreasuryProvisioningGateway = {
    async provision(input, signers) {
      calls++;
      wallets.push(input.walletAddress);
      assert.equal(signers.treasury.address, treasury.walletAddress);
      assert.equal(signers.feePayer.address, treasury.walletAddress);
      if (calls === 1) throw new Error("rpc-secret-and-private-bytes-sentinel");
      if (calls === 2) return { status: "PENDING", code: "INSUFFICIENT_SOL" };
      return {
        status: "READY",
        ...input,
        tokenAccountAddress: "fake-ata",
        feePayerAddress: signers.feePayer.address,
        feePayerLamports: 1_000_000n,
        requiredFeeLamports: 5000n,
      };
    },
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const result = await runTreasuryProvisioning(
      database.prisma,
      testEnvironment,
      { gateway },
      await claim(),
    );
    const current = await database.prisma.treasury.findUniqueOrThrow({
      where: { id: treasury.id },
    });
    assert.equal(current.walletAddress, treasury.walletAddress);
    assert.equal(current.status, attempt < 3 ? "PROVISIONING_FAILED" : "ACTIVE");
    assert.equal(result.status, attempt < 3 ? "WAITING" : "DONE");
    const outbox = await database.prisma.outboxMessage.findUniqueOrThrow({
      where: { id: message.id },
    });
    assert.equal(outbox.leaseToken, null);
    assert.equal(outbox.leaseUntil, null);
    assert(!JSON.stringify(outbox).includes("rpc-secret-and-private-bytes-sentinel"));
    if (attempt === 2) assert.equal(outbox.lastError, "INSUFFICIENT_SOL");
    assert.deepEqual((await app.inject(request)).json(), treasury);
  }
  assert.deepEqual(wallets, [
    treasury.walletAddress,
    treasury.walletAddress,
    treasury.walletAddress,
  ]);
  assert.equal(
    await database.prisma.treasurySigner.count({
      where: { companyId: a.companyId, treasuryId: treasury.id },
    }),
    1,
  );
});

test("provisioning uses an explicitly configured distinct funding fee payer and lease loss cannot mark Treasury ACTIVE", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const create = await app.inject({
    method: "POST",
    url: "/treasuries",
    headers: { ...authHeaders(a.authUserId), "idempotency-key": randomUUID() },
    payload: { name: "Funded" },
  });
  const treasury = create.json();
  const message = await database.prisma.outboxMessage.findUniqueOrThrow({
    where: {
      companyId_kind_deduplicationKey: {
        companyId: a.companyId,
        kind: "TREASURY_PROVISIONING",
        deduplicationKey: treasury.id,
      },
    },
  });
  const leaseToken = randomUUID();
  await database.prisma
    .$executeRaw`UPDATE trevio.outbox_messages SET status='RUNNING', lease_token=${leaseToken}::uuid, lease_until=clock_timestamp()+interval '60 seconds' WHERE id=${message.id}::uuid`;
  const funding = await createProtectedWallet(
    testEnvironment.TREASURY_KEY_ENCRYPTION_KEY,
    fundingSecretContext(testEnvironment.SANDBOX_FUNDING_SIGNER_REFERENCE),
  );
  const replacementToken = randomUUID();
  let replaceLease = true;
  const gateway: TreasuryProvisioningGateway = {
    async provision(input, signers) {
      assert.notEqual(signers.treasury.address, signers.feePayer.address);
      assert.equal(signers.feePayer.address, funding.walletAddress);
      if (replaceLease)
        await database.prisma.outboxMessage.update({
          where: { id: message.id },
          data: { leaseToken: replacementToken },
        });
      return {
        status: "READY",
        ...input,
        tokenAccountAddress: "fake-ata",
        feePayerAddress: signers.feePayer.address,
        feePayerLamports: 1_000_000n,
        requiredFeeLamports: 5000n,
      };
    },
  };
  const dependencies = {
    gateway,
    funding: {
      async load() {
        return funding;
      },
    },
    feePayer: "sandbox-funding" as const,
  };
  assert.equal(
    (
      await runTreasuryProvisioning(database.prisma, testEnvironment, dependencies, {
        companyId: a.companyId,
        outboxId: message.id,
        leaseToken,
      })
    ).status,
    "FENCED",
  );
  assert.equal(
    (await database.prisma.treasury.findUniqueOrThrow({ where: { id: treasury.id } })).status,
    "PROVISIONING",
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { companyId: a.companyId, entityId: treasury.id, action: "TREASURY_PROVISIONED" },
    }),
    0,
  );
  replaceLease = false;
  assert.equal(
    (
      await runTreasuryProvisioning(database.prisma, testEnvironment, dependencies, {
        companyId: a.companyId,
        outboxId: message.id,
        leaseToken: replacementToken,
      })
    ).status,
    "DONE",
  );
  const audit = await database.prisma.auditEvent.findFirstOrThrow({
    where: { companyId: a.companyId, entityId: treasury.id, action: "TREASURY_PROVISIONED" },
  });
  assert.equal((audit.after as { feePayerAddress: string }).feePayerAddress, funding.walletAddress);
});
