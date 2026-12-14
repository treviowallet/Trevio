import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createKeyPairSignerFromPrivateKeyBytes } from "@solana/kit";
import { buildApp } from "../../src/application.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { createDatabase } from "../../src/plugins/database.js";
import { expenseService } from "../../src/modules/expenses/service.js";
import { settleExpense } from "../../src/modules/expenses/settlement.js";
import { expenseCreateSchema } from "../../src/modules/expenses/schemas.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { observeTestBalance } from "../support/financial-fixtures.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";

const recipientWalletAddress = (
  await createKeyPairSignerFromPrivateKeyBytes(new Uint8Array(32).fill(27))
).address;
const databaseEnv = () => ({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const database = createDatabase(databaseEnv());
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const employeeUser = randomUUID();
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { status: "ACTIVE", authUserId: employeeUser },
  });
  await database.prisma.membership.create({
    data: { companyId: a.companyId, authUserId: employeeUser, role: "EMPLOYEE" },
  });
  await observeTestBalance(database.prisma, a, 100_000_000n, new Date());
  const payload = {
    spendingAccountId: a.account.id,
    categoryId: a.category.id,
    amount: "20",
    recipientWalletAddress,
  };
  const scope = {
    companyId: a.companyId,
    membershipId: a.membership.id,
    actorUserId: a.authUserId,
    role: "ADMIN" as const,
  };
  return { database, app, a, employeeUser, payload, scope };
}

test("expense options expose only own active accounts and company category names, with pagination and admission guards", async (t) => {
  const { database, app, a, employeeUser } = await setup(t);
  const foreign = await companyFixture(database.prisma);
  const other = await database.prisma.employee.create({
    data: {
      companyId: a.companyId,
      name: "Other employee",
      email: `${randomUUID()}@example.test`,
      status: "ACTIVE",
      authUserId: randomUUID(),
      activePolicyId: a.policy.id,
    },
  });
  const account = await database.prisma.spendingAccount.create({
    data: {
      companyId: a.companyId,
      employeeId: other.id,
      treasuryId: a.treasury.id,
      name: "Other account",
    },
  });
  const secondCategory = await database.prisma.category.create({
    data: {
      companyId: a.companyId,
      name: "Meals",
      normalizedName: "meals",
    },
  });
  await database.prisma.category.create({
    data: {
      companyId: a.companyId,
      name: "Inactive",
      normalizedName: "inactive",
      status: "INACTIVE",
    },
  });
  const headers = authHeaders(employeeUser);
  const first = await app.inject({ method: "GET", url: "/expenses/options?limit=1", headers });
  assert.equal(first.statusCode, 200, first.body);
  assert.deepEqual(
    first.json().accounts.map((row: { id: string }) => row.id),
    [a.account.id],
  );
  assert.equal(first.json().nextAccountCursor, null);
  assert(first.json().nextCategoryCursor);
  const second = await app.inject({
    method: "GET",
    url: `/expenses/options?limit=1&categoryCursor=${first.json().nextCategoryCursor}`,
    headers,
  });
  assert.equal(second.statusCode, 200, second.body);
  assert.equal(second.json().nextCategoryCursor, null);
  assert.deepEqual(
    [first.json().categories[0].id, second.json().categories[0].id].sort(),
    [a.category.id, secondCategory.id].sort(),
  );
  assert(!first.body.includes(foreign.category.id));
  assert(!first.body.includes(other.id));
  assert(!first.body.includes(account.id));
  const admin = await app.inject({
    method: "GET",
    url: "/expenses/options",
    headers: authHeaders(a.authUserId),
  });
  assert.equal(admin.statusCode, 200, admin.body);
  assert.equal(admin.json().accounts.length, 2);
  assert.deepEqual(Object.keys(admin.json().categories[0]).sort(), ["id", "name"]);
  assert.equal((await app.inject({ method: "GET", url: "/expenses/options" })).statusCode, 401);
  await database.prisma.company.update({
    where: { id: a.companyId },
    data: { accessStatus: "SUSPENDED", accessVersion: { increment: 1 } },
  });
  assert.equal(
    (await app.inject({ method: "GET", url: "/expenses/options", headers })).statusCode,
    403,
  );
});

test("expense approval persists immutable snapshots/periods/reserve/job; same-key HTTP race recovers one decision with normalized amount", async (t) => {
  const { database, app, a, payload, employeeUser } = await setup(t);
  const headers = { ...authHeaders(employeeUser), "idempotency-key": randomUUID() };
  const responses = await Promise.all(
    ["20", "20.000000"].map((amount) =>
      app.inject({ method: "POST", url: "/expenses", headers, payload: { ...payload, amount } }),
    ),
  );
  responses.forEach((response) => assert.equal(response.statusCode, 202, response.body));
  assert.deepEqual(responses[0].json(), responses[1].json());
  const dto = responses[0].json();
  assert.equal(dto.status, "APPROVED");
  assert.equal(dto.pendingReason, "QUEUED_FOR_PAYMENT");
  assert.equal(dto.treasuryId, a.treasury.id);
  assert.equal(dto.spendingAccountAssignmentId, a.assignment.id);
  assert.equal(
    await database.prisma.expense.count({
      where: { companyId: a.companyId, idempotencyKey: headers["idempotency-key"] },
    }),
    1,
  );
  assert.equal(await database.prisma.expenseReservation.count({ where: { expenseId: dto.id } }), 1);
  assert.equal(await database.prisma.paymentJob.count({ where: { expenseId: dto.id } }), 1);
  const evaluation = await database.prisma.expenseEvaluation.findFirstOrThrow({
    where: { expenseId: dto.id },
  });
  assert.equal(evaluation.policyVersion, 1);
  assert.equal(
    (evaluation.evaluation as { budget: { monthlyLimit: string } }).budget.monthlyLimit,
    "100.000000",
  );
  const reservation = await database.prisma.expenseReservation.findFirstOrThrow({
    where: { expenseId: dto.id },
  });
  assert(
    reservation.policyPeriodStart && reservation.dailyPeriodEnd && reservation.budgetPeriodEnd,
  );
  const conflict = await app.inject({
    method: "POST",
    url: "/expenses",
    headers,
    payload: { ...payload, amount: "21" },
  });
  assert.equal(conflict.statusCode, 409);
  const get = await app.inject({ url: `/expenses/${dto.id}`, headers: authHeaders(employeeUser) });
  assert.equal(get.statusCode, 200);
  assert.equal(get.json().status, "APPROVED");
  const listed = await app.inject({ url: "/expenses?limit=1", headers: authHeaders(employeeUser) });
  assert.equal(listed.statusCode, 200, listed.body);
  assert.equal(listed.json().items[0].id, dto.id);
  assert(listed.json().nextCursor);
  const next = await app.inject({
    url: `/expenses?limit=1&cursor=${dto.id}`,
    headers: authHeaders(employeeUser),
  });
  assert.equal(next.json().items[0].id, a.expense.id);
  assert(!responses[0].body.includes("signedTransaction"));
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/transactions",
        headers: authHeaders(a.authUserId),
        payload: {},
      })
    ).statusCode,
    404,
  );
});

test("declined expense has no reserve/job and idempotent replay keeps original refusal after rules change", async (t) => {
  const { database, app, a, payload, employeeUser } = await setup(t);
  await database.prisma.spendingPolicy.update({
    where: { id: a.policy.id },
    data: { singleTransactionLimitAtomic: 10_000_000n },
  });
  const headers = { ...authHeaders(employeeUser), "idempotency-key": randomUUID() };
  const first = await app.inject({ method: "POST", url: "/expenses", headers, payload });
  assert.equal(first.statusCode, 422, first.body);
  assert.equal(first.json().code, "SINGLE_TRANSACTION_LIMIT_EXCEEDED");
  assert.equal(first.json().status, "DECLINED");
  assert.equal(
    await database.prisma.expenseReservation.count({ where: { expenseId: first.json().id } }),
    0,
  );
  assert.equal(
    await database.prisma.paymentJob.count({ where: { expenseId: first.json().id } }),
    0,
  );
  await database.prisma.spendingPolicy.update({
    where: { id: a.policy.id },
    data: { singleTransactionLimitAtomic: null, version: 2 },
  });
  const replay = await app.inject({ method: "POST", url: "/expenses", headers, payload });
  assert.equal(replay.statusCode, 422);
  assert.deepEqual(replay.json(), first.json());
  const get = await app.inject({
    url: `/expenses/${first.json().id}`,
    headers: authHeaders(a.authUserId),
  });
  assert.equal(get.statusCode, 200);
  assert.equal(get.json().policyVersion, 1);
});

test("job creation failure rolls back expense, evaluation, reserve, audit and idempotency; stale or inconclusive balances authorize nothing", async (t) => {
  const { database, a, payload, scope } = await setup(t);
  const before = await database.prisma.expense.count({ where: { companyId: a.companyId } });
  const broken = database.prisma.$extends({
    query: {
      paymentJob: {
        async create() {
          throw new Error("job-insert-secret-sentinel");
        },
      },
    },
  });
  const key = randomUUID();
  await assert.rejects(
    expenseService(broken as unknown as PrismaClient, testEnvironment).create(
      scope,
      key,
      expenseCreateSchema.parse(payload),
    ),
    /job-insert-secret-sentinel/,
  );
  assert.equal(await database.prisma.expense.count({ where: { companyId: a.companyId } }), before);
  assert.equal(
    await database.prisma.expenseReservation.count({ where: { companyId: a.companyId } }),
    0,
  );
  assert.equal(
    await database.prisma.expenseEvaluation.count({ where: { companyId: a.companyId } }),
    1,
  );
  assert.equal(
    await database.prisma.idempotencyRecord.count({ where: { companyId: a.companyId, key } }),
    0,
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { companyId: a.companyId, action: "EXPENSE_APPROVED" },
    }),
    0,
  );
  const service = expenseService(
    database.prisma,
    testEnvironment,
    () => new Date(Date.now() + testEnvironment.BALANCE_MAX_AGE_MS + 1000),
  );
  await assert.rejects(service.create(scope, randomUUID(), expenseCreateSchema.parse(payload)), {
    code: "BALANCE_RECONCILIATION_REQUIRED",
  });
  await database.prisma.treasuryBalanceObservation.updateMany({
    where: { treasuryId: a.treasury.id },
    data: { status: "UNRECONCILED" },
  });
  await assert.rejects(
    expenseService(database.prisma, testEnvironment).create(
      scope,
      randomUUID(),
      expenseCreateSchema.parse(payload),
    ),
    { code: "BALANCE_RECONCILIATION_REQUIRED" },
  );
  assert.equal(await database.prisma.expense.count({ where: { companyId: a.companyId } }), before);
});

test("employee ownership and known foreign IDs protect expense creation, replay, detail, filters and cursors; ADMIN can operate own company's employee", async (t) => {
  const { database, app, a, employeeUser, payload } = await setup(t);
  const b = await companyFixture(database.prisma);
  const employee2User = randomUUID();
  const employee2 = await database.prisma.employee.create({
    data: {
      companyId: a.companyId,
      name: "Colleague",
      email: "colleague@example.test",
      status: "ACTIVE",
      authUserId: employee2User,
      activePolicyId: a.policy.id,
    },
  });
  await database.prisma.membership.create({
    data: { companyId: a.companyId, authUserId: employee2User, role: "EMPLOYEE" },
  });
  const key = randomUUID();
  const approved = await app.inject({
    method: "POST",
    url: "/expenses",
    headers: { ...authHeaders(employeeUser), "idempotency-key": key },
    payload,
  });
  assert.equal(approved.statusCode, 202, approved.body);
  const otherHeaders = { ...authHeaders(employee2User), "idempotency-key": key };
  const colleagueReplay = await app.inject({
    method: "POST",
    url: "/expenses",
    headers: otherHeaders,
    payload,
  });
  assert.equal(colleagueReplay.statusCode, 404);
  assert(!colleagueReplay.body.includes(approved.json().id));
  for (const url of [
    `/expenses/${approved.json().id}`,
    `/expenses?employeeId=${a.employee.id}`,
    `/expenses?cursor=${approved.json().id}`,
  ])
    assert.equal((await app.inject({ url, headers: otherHeaders })).statusCode, 404);
  const ownList = await app.inject({ url: "/expenses", headers: otherHeaders });
  assert.deepEqual(ownList.json().items, []);
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/expenses",
        headers: { ...authHeaders(a.authUserId), "idempotency-key": randomUUID() },
        payload,
      })
    ).statusCode,
    202,
  );
  for (const url of [
    `/expenses/${b.expense.id}`,
    `/expenses?treasuryId=${b.treasury.id}`,
    `/expenses?categoryId=${b.category.id}`,
    `/expenses?employeeId=${b.employee.id}`,
  ])
    assert.equal((await app.inject({ url, headers: authHeaders(a.authUserId) })).statusCode, 404);
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/expenses",
        headers: { ...authHeaders(a.authUserId), "idempotency-key": randomUUID() },
        payload: { ...payload, spendingAccountId: b.account.id },
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/expenses",
        headers: authHeaders(a.authUserId),
        payload,
      })
    ).statusCode,
    400,
  );
  assert.equal((await app.inject({ method: "POST", url: "/expenses", payload })).statusCode, 401);
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/expenses",
        headers: authHeaders(a.authUserId),
        payload: { ...payload, employeeId: employee2.id },
      })
    ).statusCode,
    400,
  );
});

test("authorization rechecks rules after waiting on Treasury lock, preserving the committed version", async (t) => {
  const { database, a, payload, scope } = await setup(t);
  const locked = deferred();
  const discovered = deferred();
  const blocker = database.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM trevio.treasuries WHERE id=${a.treasury.id}::uuid FOR UPDATE`;
    locked.resolve();
    await discovered.promise;
    await tx.spendingPolicy.update({
      where: { id: a.policy.id },
      data: { version: 2, singleTransactionLimitAtomic: 1_000_000n },
    });
  });
  await locked.promise;
  const intercepted = database.prisma.$extends({
    query: {
      categoryBudget: {
        async findFirst({ args, query }) {
          const result = await query(args);
          discovered.resolve();
          return result;
        },
      },
    },
  });
  const result = await expenseService(
    intercepted as unknown as PrismaClient,
    testEnvironment,
  ).create(scope, randomUUID(), expenseCreateSchema.parse(payload));
  await blocker;
  assert.equal(result.responseStatus, 422);
  assert.equal(result.response.code, "SINGLE_TRANSACTION_LIMIT_EXCEEDED");
  assert.equal(result.response.policyVersion, 2);
  assert.equal(
    await database.prisma.expenseReservation.count({ where: { companyId: a.companyId } }),
    0,
  );
});

test("automatic margin is cumulative; category, daily limit, missing/inactive policy and inactive account refuse separately", async (t) => {
  const { database, a, payload, scope } = await setup(t);
  const service = expenseService(database.prisma, testEnvironment);
  await database.prisma.spendingPolicy.update({
    where: { id: a.policy.id },
    data: { periodLimitAtomic: 10_000_000n, overageAllowanceAtomic: 15_000_000n },
  });
  const first = await service.create(scope, randomUUID(), expenseCreateSchema.parse(payload));
  assert.equal(first.responseStatus, 202);
  assert.equal(first.response.status, "APPROVED");
  const second = await service.create(
    scope,
    randomUUID(),
    expenseCreateSchema.parse({ ...payload, amount: "6" }),
  );
  assert.equal(second.response.code, "PERIOD_LIMIT_EXCEEDED");
  await database.prisma.spendingPolicy.update({
    where: { id: a.policy.id },
    data: { dailyLimitAtomic: 20_000_000n },
  });
  const daily = await service.create(
    scope,
    randomUUID(),
    expenseCreateSchema.parse({ ...payload, amount: "1" }),
  );
  assert.equal(daily.response.code, "DAILY_LIMIT_EXCEEDED");
  await database.prisma.policyCategory.deleteMany({ where: { policyId: a.policy.id } });
  const category = await service.create(scope, randomUUID(), expenseCreateSchema.parse(payload));
  assert.equal(category.response.code, "CATEGORY_NOT_ALLOWED");
  await database.prisma.spendingPolicy.update({
    where: { id: a.policy.id },
    data: { status: "INACTIVE" },
  });
  assert.equal(
    (await service.create(scope, randomUUID(), expenseCreateSchema.parse(payload))).response.code,
    "POLICY_INACTIVE",
  );
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { activePolicyId: null },
  });
  assert.equal(
    (await service.create(scope, randomUUID(), expenseCreateSchema.parse(payload))).response.code,
    "POLICY_MISSING",
  );
  await database.prisma.spendingAccount.update({
    where: { id: a.account.id },
    data: { status: "INACTIVE" },
  });
  assert.equal(
    (await service.create(scope, randomUUID(), expenseCreateSchema.parse(payload))).response.code,
    "SPENDING_ACCOUNT_INACTIVE",
  );
});

test("idempotent replay survives account retargeting to a Treasury without the original category budget", async (t) => {
  const { app, a, payload } = await setup(t);
  const headers = { ...authHeaders(a.authUserId), "idempotency-key": randomUUID() };
  const first = await app.inject({ method: "POST", url: "/expenses", headers, payload });
  assert.equal(first.statusCode, 202);
  const treasury = await app.inject({
    method: "POST",
    url: "/treasuries",
    headers: { ...authHeaders(a.authUserId), "idempotency-key": randomUUID() },
    payload: { name: "New destination" },
  });
  assert.equal(treasury.statusCode, 201, treasury.body);
  const moved = await app.inject({
    method: "PATCH",
    url: `/spending-accounts/${a.account.id}`,
    headers: authHeaders(a.authUserId),
    payload: { treasuryId: treasury.json().id },
  });
  assert.equal(moved.statusCode, 200, moved.body);
  const replay = await app.inject({ method: "POST", url: "/expenses", headers, payload });
  assert.equal(replay.statusCode, 202, replay.body);
  assert.deepEqual(replay.json(), first.json());
});

for (const resource of ["employee", "budget", "treasury"] as const) {
  test(`independent PostgreSQL connections serialize two 80-USDC requests against last 100 of ${resource}`, async (t) => {
    const { database, a, scope, payload } = await setup(t);
    const otherDatabase = createDatabase(databaseEnv());
    t.after(() => otherDatabase.close());
    // Leave exactly one bottleneck; finite allocation stays funded in each case.
    await database.prisma.spendingPolicy.update({
      where: { id: a.policy.id },
      data: { periodLimitAtomic: resource === "employee" ? 100_000_000n : 1000_000_000n },
    });
    await database.prisma.categoryBudget.update({
      where: { id: a.budget.id },
      data: { monthlyLimitAtomic: resource === "budget" ? 100_000_000n : null },
    });
    if (resource !== "treasury")
      await observeTestBalance(database.prisma, a, 1000_000_000n, new Date(), 101n);
    const parsed = expenseCreateSchema.parse({ ...payload, amount: "80" });
    const responses = await Promise.all([
      expenseService(database.prisma, testEnvironment).create(scope, randomUUID(), parsed),
      expenseService(otherDatabase.prisma, testEnvironment).create(scope, randomUUID(), parsed),
    ]);
    assert.deepEqual(responses.map((response) => response.responseStatus).sort(), [202, 422]);
    const declined = responses.find((response) => response.responseStatus === 422)!;
    assert.equal(
      declined.response.code,
      resource === "employee"
        ? "PERIOD_LIMIT_EXCEEDED"
        : resource === "budget"
          ? "CATEGORY_BUDGET_INSUFFICIENT"
          : "TREASURY_INSUFFICIENT_FUNDS",
    );
    const reservations = await database.prisma.expenseReservation.findMany({
      where: { companyId: a.companyId, status: "ACTIVE" },
    });
    assert.equal(reservations.length, 1);
    assert.equal(reservations[0].amountAtomic, 80_000_000n);
  });
}

test("settlement keeps reserve on timeout, requires matching provenance and consumes once; definitive failure releases only once", async (t) => {
  const { database, a, payload, scope } = await setup(t);
  const service = expenseService(database.prisma, testEnvironment);
  async function prepared() {
    const result = await service.create(scope, randomUUID(), expenseCreateSchema.parse(payload));
    assert.equal(result.responseStatus, 202);
    const expenseId = result.resourceId!;
    const attempt = await database.prisma.blockchainTransaction.create({
      data: {
        companyId: a.companyId,
        treasuryId: a.treasury.id,
        expenseId,
        kind: "EXPENSE_PAYMENT",
        network: "devnet",
        tokenMint: a.treasury.tokenMint,
        signature: randomUUID(),
        signedTransaction: "fixture-signed-bytes",
        recentBlockhash: "fixture-blockhash",
        lastValidBlockHeight: 1000n,
        sourceWalletAddress: a.treasury.walletAddress,
        destinationWalletAddress: recipientWalletAddress,
        amountAtomic: 20_000_000n,
      },
    });
    return { companyId: a.companyId, expenseId, attemptId: attempt.id };
  }
  const first = await prepared();
  assert.equal(await settleExpense(database.prisma, first, { status: "TIMEOUT" }), "PENDING");
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: first.expenseId },
      })
    ).status,
    "ACTIVE",
  );
  for (const data of [
    { amountAtomic: 1n },
    { recipientWalletAddress: a.treasury.walletAddress },
    { treasuryId: randomUUID() },
    { categoryId: randomUUID() },
  ])
    await assert.rejects(database.prisma.expense.update({ where: { id: first.expenseId }, data }));
  const outcome = { status: "FINALIZED" as const, slot: 101n, finalizedAt: new Date() };
  const parallel = await Promise.all([
    settleExpense(database.prisma, first, outcome),
    settleExpense(database.prisma, first, outcome),
  ]);
  assert.deepEqual(parallel.sort(), ["REPLAY", "SETTLED"]);
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: first.expenseId },
      })
    ).status,
    "CONSUMED",
  );
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: first.expenseId } })).status,
    "CONFIRMED",
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { entityId: first.expenseId, action: "EXPENSE_CONFIRMED" },
    }),
    1,
  );
  const second = await prepared();
  const badAttempt = await database.prisma.blockchainTransaction.create({
    data: {
      companyId: a.companyId,
      treasuryId: a.treasury.id,
      kind: "TREASURY_DEPOSIT",
      tokenMint: a.treasury.tokenMint,
      signature: randomUUID(),
      instructionIndex: 1,
      status: "FINALIZED",
      slot: 101n,
      finalizedAt: new Date(),
      sourceWalletAddress: "fake-source",
      destinationWalletAddress: a.treasury.walletAddress,
      amountAtomic: 20_000_000n,
    },
  });
  await assert.rejects(
    settleExpense(database.prisma, { ...second, attemptId: badAttempt.id }, outcome),
    { code: "PAYMENT_PROVENANCE_CONFLICT" },
  );
  assert.equal(
    await settleExpense(database.prisma, second, {
      status: "DEFINITIVE_FAILURE",
      failureCode: "ONCHAIN_ERROR",
    }),
    "SETTLED",
  );
  assert.equal(
    await settleExpense(database.prisma, second, {
      status: "DEFINITIVE_FAILURE",
      failureCode: "ONCHAIN_ERROR",
    }),
    "REPLAY",
  );
  assert.equal(
    (
      await database.prisma.expenseReservation.findFirstOrThrow({
        where: { expenseId: second.expenseId },
      })
    ).status,
    "RELEASED",
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { entityId: second.expenseId, action: "EXPENSE_FAILED" },
    }),
    1,
  );
});
