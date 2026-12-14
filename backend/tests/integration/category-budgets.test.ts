import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { budgetService } from "../../src/modules/category-budgets/service.js";
import { treasuryAllocation } from "../../src/modules/category-budgets/accounting.js";
import { financialTransaction } from "../../src/utils/financial-locks.js";
import { policyPeriod } from "../../src/utils/periods.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture, type CompanyFixture } from "../support/fixtures.js";
import { observeTestBalance, committedExpense } from "../support/financial-fixtures.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { assertIsolation } from "../support/isolation.js";

function setup() {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  return { database, app };
}
const scope = (a: CompanyFixture) => ({
  companyId: a.companyId,
  membershipId: a.membership.id,
  actorUserId: a.authUserId,
  role: "ADMIN" as const,
});

test("concurrent allocations serialize on the selected Treasury, cannot spend another company's funds and preserve pair identity", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const now = new Date();
  await database.prisma.categoryBudget.update({
    where: { id: a.budget.id },
    data: { monthlyLimitAtomic: 0n },
  });
  await observeTestBalance(database.prisma, a, 100_000_000n, now);
  const categories = await Promise.all(
    [1, 2].map((number) =>
      database.prisma.category.create({
        data: {
          companyId: a.companyId,
          name: `Allocation ${number}`,
          normalizedName: `allocation ${number}`,
        },
      }),
    ),
  );
  const headers = authHeaders(a.authUserId);
  const create = (
    categoryId: string,
    treasuryId = a.treasury.id,
    monthlyLimit: string | null = "80",
  ) =>
    app.inject({
      method: "POST",
      url: "/category-budgets",
      headers,
      payload: { categoryId, treasuryId, monthlyLimit },
    });
  const results = await Promise.all(categories.map((category) => create(category.id)));
  assert.deepEqual(results.map((result) => result.statusCode).sort(), [201, 409]);
  assert(
    results.some((result) => result.json().error?.code === "TREASURY_ALLOCATION_INSUFFICIENT"),
  );
  const winner = results.find((result) => result.statusCode === 201)!.json();
  const duplicate = await create(winner.categoryId, a.treasury.id, null);
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.json().error.code, "CATEGORY_BUDGET_CONFLICT");
  assert.equal((await create(categories[0].id, b.treasury.id, null)).statusCode, 404);
  assert.equal((await create(b.category.id, a.treasury.id, null)).statusCode, 404);
  // Two wallets in the same company do not pool their funding.
  const id = randomUUID();
  await database.prisma.$transaction(async (tx) => {
    await tx.treasury.create({
      data: {
        id,
        companyId: a.companyId,
        name: "Empty",
        walletAddress: randomUUID(),
        tokenMint: a.treasury.tokenMint,
        signerReference: id,
        status: "ACTIVE",
      },
    });
    await tx.treasurySigner.create({
      data: { companyId: a.companyId, treasuryId: id, reference: id, encryptedEnvelope: {} },
    });
    await tx.treasuryBalanceObservation.create({
      data: {
        companyId: a.companyId,
        treasuryId: id,
        amountAtomic: 0n,
        slot: 100n,
        observedAt: now,
        attemptVersion: 0,
        status: "RECONCILED",
      },
    });
  });
  assert.equal(
    (await create(categories[0].id, id, "1")).json().error.code,
    "TREASURY_ALLOCATION_INSUFFICIENT",
  );
  const unlimited = await create(
    categories.find((category) => category.id !== winner.categoryId)!.id,
    a.treasury.id,
    null,
  );
  assert.equal(unlimited.statusCode, 201, unlimited.body);
  assert.equal(unlimited.json().remaining, null);
  assert.equal(unlimited.json().indicator, "UNLIMITED");
  await assertIsolation(app, {
    userId: a.authUserId,
    ownCompanyId: a.companyId,
    otherCompanyId: b.companyId,
    requests: [
      { method: "GET", url: "/category-budgets" },
      { method: "GET", url: `/category-budgets/${b.budget.id}`, foreignResource: true },
      {
        method: "PATCH",
        url: `/category-budgets/${b.budget.id}`,
        foreignResource: true,
        payload: { monthlyLimit: null },
      },
    ],
  });
});

test("confirmed spending and pending reservations from different employees share the budget; reduction rejects less than their combined commitment", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const now = new Date();
  await observeTestBalance(database.prisma, a, 1_000_000_000n, now);
  const colleague = await database.prisma.$transaction(async (tx) => {
    const employee = await tx.employee.create({
      data: {
        companyId: a.companyId,
        name: "Colleague",
        email: "colleague@example.test",
        activePolicyId: a.policy.id,
      },
    });
    const account = await tx.spendingAccount.create({
      data: {
        companyId: a.companyId,
        employeeId: employee.id,
        treasuryId: a.treasury.id,
        name: "Colleague account",
      },
    });
    const assignment = await tx.spendingAccountAssignment.create({
      data: {
        companyId: a.companyId,
        employeeId: employee.id,
        treasuryId: a.treasury.id,
        spendingAccountId: account.id,
        revision: 1,
      },
    });
    return { employee, account, assignment };
  });
  await committedExpense(database.prisma, a, {
    amountAtomic: 40_000_000n,
    at: now,
    confirmed: true,
    finalizedSlot: 50n,
  });
  await committedExpense(database.prisma, a, {
    amountAtomic: 10_000_000n,
    at: now,
    employeeId: colleague.employee.id,
    accountId: colleague.account.id,
    assignmentId: colleague.assignment.id,
  });
  const headers = authHeaders(a.authUserId);
  const get = await app.inject({ url: `/category-budgets/${a.budget.id}`, headers });
  assert.equal(get.json().spentThisPeriod, "40.000000");
  assert.equal(get.json().reservedThisPeriod, "10.000000");
  assert.equal(get.json().remaining, "50.000000");
  const upper = await app.inject({
    url: `/category-budgets/${a.budget.id.toUpperCase()}`,
    headers,
  });
  assert.equal(upper.statusCode, 200, upper.body);
  assert.equal(upper.json().id, a.budget.id);
  const below = await app.inject({
    method: "PATCH",
    url: `/category-budgets/${a.budget.id}`,
    headers,
    payload: { monthlyLimit: "45" },
  });
  assert.equal(below.statusCode, 409);
  assert.equal(below.json().error.code, "BUDGET_BELOW_COMMITTED");
  const valid = await app.inject({
    method: "PATCH",
    url: `/category-budgets/${a.budget.id}`,
    headers,
    payload: { monthlyLimit: "50", status: "INACTIVE" },
  });
  assert.equal(valid.statusCode, 200, valid.body);
  assert.equal(valid.json().remaining, "0.000000");
  assert.equal(valid.json().indicator, "AT_LIMIT");
  assert.equal(valid.json().status, "INACTIVE");
  assert.equal(
    (await database.prisma.categoryBudget.findUniqueOrThrow({ where: { id: a.budget.id } }))
      .monthlyLimitAtomic,
    50_000_000n,
  );
});

test("month renewal never creates credit: old reservations carry forward, reflected spends are not deducted twice and deficit blocks increased allocation", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const oldDate = new Date("2026-09-30T12:00:00Z");
  const now = new Date("2026-10-01T12:00:00Z");
  await observeTestBalance(database.prisma, a, 100_000_000n, now);
  await committedExpense(database.prisma, a, {
    amountAtomic: 40_000_000n,
    at: oldDate,
    confirmed: true,
    finalizedSlot: 90n,
  });
  await committedExpense(database.prisma, a, { amountAtomic: 20_000_000n, at: oldDate });
  const observation = await database.prisma.treasuryBalanceObservation.findFirstOrThrow({
    where: { companyId: a.companyId, treasuryId: a.treasury.id },
  });
  const projection = await financialTransaction(
    database.prisma,
    { companyId: a.companyId, treasuryIds: [a.treasury.id] },
    (tx) =>
      treasuryAllocation(
        tx,
        { companyId: a.companyId, treasuryId: a.treasury.id },
        policyPeriod("MONTHLY", a.company.timezone, () => now),
        observation,
      ),
  );
  assert.equal(projection.balance, 100_000_000n);
  assert.equal(projection.confirmedUnreflected, 0n);
  assert.equal(projection.activeUnreflected, 20_000_000n);
  assert.equal(projection.allocatedRemaining, 120_000_000n);
  assert.equal(projection.rawAvailableToAllocate, -20_000_000n);
  assert.equal(projection.fundingRequired, 20_000_000n);
  const service = budgetService(database.prisma, testEnvironment, () => now);
  await assert.rejects(service.patch(scope(a), a.budget.id, { monthlyLimit: "110" }), {
    code: "TREASURY_ALLOCATION_INSUFFICIENT",
  });
  const reduce = await service.patch(scope(a), a.budget.id, { monthlyLimit: "80" });
  assert.equal(reduce.pendingFromPreviousPeriods, "20.000000");
  assert.equal(reduce.remaining, "80.000000");
  assert.equal(
    (
      await database.prisma.treasuryBalanceObservation.findUniqueOrThrow({
        where: { id: observation.id },
      })
    ).amountAtomic,
    100_000_000n,
  );
});
