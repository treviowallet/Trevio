import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import {
  employeeConsumption,
  assignEmployeePolicy,
} from "../../src/modules/policies/consumption.js";
import { policyService } from "../../src/modules/policies/service.js";
import { financialTransaction } from "../../src/utils/financial-locks.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture, type CompanyFixture } from "../support/fixtures.js";
import { committedExpense } from "../support/financial-fixtures.js";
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

test("policy CRUD validates own categories/defaults and version; shared rule edits preserve immutable past evaluations", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const headers = authHeaders(a.authUserId);
  const payload = { name: "Standard", periodLimit: "10000", allowedCategoryIds: [a.category.id] };
  const create = await app.inject({ method: "POST", url: "/policies", headers, payload });
  assert.equal(create.statusCode, 201, create.body);
  assert.equal(create.json().version, 1);
  assert.equal(create.json().periodType, "MONTHLY");
  assert.equal(create.json().overageAllowance, "0.000000");
  assert.equal(create.json().dailyLimit, null);
  const invalid = await app.inject({
    method: "POST",
    url: "/policies",
    headers,
    payload: { ...payload, periodLimit: "invalid" },
  });
  assert.equal(invalid.statusCode, 400);
  const foreignCategory = await app.inject({
    method: "POST",
    url: "/policies",
    headers,
    payload: { ...payload, allowedCategoryIds: [b.category.id] },
  });
  assert.equal(foreignCategory.statusCode, 404);
  const duplicateCategory = await app.inject({
    method: "POST",
    url: "/policies",
    headers,
    payload: { ...payload, allowedCategoryIds: [a.category.id, a.category.id.toUpperCase()] },
  });
  assert.equal(duplicateCategory.statusCode, 400);
  const oldEvaluation = await database.prisma.expenseEvaluation.findUniqueOrThrow({
    where: { id: a.evaluation.id },
  });
  const patch = await app.inject({
    method: "PATCH",
    url: `/policies/${a.policy.id}`,
    headers,
    payload: { overageAllowance: "10", dailyLimit: "50", allowedCategoryIds: [] },
  });
  assert.equal(patch.statusCode, 200, patch.body);
  assert.equal(patch.json().version, 2);
  assert.equal(patch.json().effectivePeriodLimit, "110.000000");
  assert.deepEqual(patch.json().allowedCategoryIds, []);
  assert.equal(
    (await database.prisma.employee.findUniqueOrThrow({ where: { id: a.employee.id } }))
      .authorizationEpoch,
    2,
  );
  assert.deepEqual(
    await database.prisma.expenseEvaluation.findUniqueOrThrow({ where: { id: oldEvaluation.id } }),
    oldEvaluation,
  );
  const periodChange = await app.inject({
    method: "PATCH",
    url: `/policies/${a.policy.id}`,
    headers,
    payload: { periodType: "WEEKLY" },
  });
  assert.equal(periodChange.statusCode, 409);
  assert.equal(periodChange.json().error.code, "PERIOD_TRANSITION_REQUIRED");
  assert.equal(
    (await database.prisma.spendingPolicy.findUniqueOrThrow({ where: { id: a.policy.id } }))
      .version,
    2,
  );
  const overflow = await app.inject({
    method: "PATCH",
    url: `/policies/${a.policy.id}`,
    headers,
    payload: { periodLimit: "9223372036854.775807", overageAllowance: "0.000001" },
  });
  assert.equal(overflow.statusCode, 400);
  await assertIsolation(app, {
    userId: a.authUserId,
    ownCompanyId: a.companyId,
    otherCompanyId: b.companyId,
    requests: [
      { method: "GET", url: "/policies" },
      { method: "GET", url: `/policies/${b.policy.id}`, foreignResource: true },
      {
        method: "PATCH",
        url: `/policies/${b.policy.id}`,
        foreignResource: true,
        payload: { periodLimit: "1" },
      },
    ],
  });
  const list = await app.inject({ url: "/policies?limit=1", headers });
  const next = await app.inject({
    url: `/policies?limit=1&cursor=${list.json().nextCursor}`,
    headers,
  });
  assert.notEqual(list.json().items[0].id, next.json().items[0].id);
});

test("policy switch preserves employee consumption, guarded period transitions deduplicate windows and ONE_TIME never resets", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { createdAt: new Date("2026-01-01T00:00:00Z") },
  });
  const now = new Date("2026-10-07T12:00:00Z");
  await committedExpense(database.prisma, a, {
    amountAtomic: 40_000_000n,
    at: new Date("2026-10-02T12:00:00Z"),
    confirmed: true,
  });
  await committedExpense(database.prisma, a, { amountAtomic: 10_000_000n, at: now });
  await committedExpense(database.prisma, a, {
    amountAtomic: 20_000_000n,
    at: new Date("2026-09-30T12:00:00Z"),
  });
  const target = await database.prisma.spendingPolicy.create({
    data: {
      companyId: a.companyId,
      name: "Higher cap",
      periodType: "MONTHLY",
      periodLimitAtomic: 200_000_000n,
    },
  });
  const locks = {
    companyId: a.companyId,
    treasuryIds: [a.treasury.id],
    employeeIds: [a.employee.id],
    budgetIds: [a.budget.id],
  };
  await financialTransaction(database.prisma, locks, async (tx) =>
    assignEmployeePolicy(
      tx,
      await tx.employee.findUniqueOrThrow({ where: { id: a.employee.id } }),
      target.id,
      a.company.timezone,
      now,
    ),
  );
  const consumption = (at: Date) =>
    financialTransaction(database.prisma, locks, async (tx) =>
      employeeConsumption(
        tx,
        await tx.employee.findUniqueOrThrow({ where: { id: a.employee.id } }),
        await tx.spendingPolicy.findUniqueOrThrow({ where: { id: target.id } }),
        a.company.timezone,
        at,
      ),
    );
  assert.equal((await consumption(now)).committed, 70_000_000n);
  assert.equal((await consumption(now)).dailyCommitted, 10_000_000n);
  // Another employee sharing this policy has independent consumption.
  const colleague = await database.prisma.employee.create({
    data: {
      companyId: a.companyId,
      name: "Other",
      email: "other@example.test",
      activePolicyId: target.id,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    },
  });
  const other = await database.prisma.$transaction(async (tx) =>
    employeeConsumption(tx, colleague, target, a.company.timezone, now),
  );
  assert.equal(other.committed, 0n);
  const service = policyService(database.prisma, () => now);
  await service.patch(scope(a), target.id, {
    periodType: "WEEKLY",
    periodTransition: { preserveConsumption: true },
  });
  assert.equal(
    (await consumption(now)).committed,
    70_000_000n,
    "monthly spend remains inside transition guard and is not counted twice",
  );
  const transition = await database.prisma.employeePeriodTransition.findFirstOrThrow({
    where: { employeeId: a.employee.id },
  });
  assert.equal(transition.guardUntil?.toISOString(), "2026-11-01T03:00:00.000Z");
  assert.equal(
    (await consumption(new Date("2026-11-02T12:00:00Z"))).committed,
    30_000_000n,
    "old active reservations still carry, old confirmed spend leaves the expired window",
  );
  await service.patch(scope(a), target.id, {
    periodType: "ONE_TIME",
    periodTransition: { preserveConsumption: true },
  });
  const lifetime = await consumption(new Date("2027-01-07T12:00:00Z"));
  assert.equal(lifetime.period.start.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(lifetime.period.end, null);
  assert.equal(lifetime.committed, 70_000_000n);
  // Swapping to a fresh ONE_TIME policy retains the same historical anchor and sums.
  const second = await database.prisma.spendingPolicy.create({
    data: {
      companyId: a.companyId,
      name: "Another lifetime policy",
      periodType: "ONE_TIME",
      periodLimitAtomic: 300_000_000n,
    },
  });
  await financialTransaction(database.prisma, locks, async (tx) =>
    assignEmployeePolicy(
      tx,
      await tx.employee.findUniqueOrThrow({ where: { id: a.employee.id } }),
      second.id,
      a.company.timezone,
      now,
    ),
  );
  const stable = await database.prisma.$transaction(async (tx) =>
    employeeConsumption(
      tx,
      await tx.employee.findUniqueOrThrow({ where: { id: a.employee.id } }),
      second,
      a.company.timezone,
      new Date("2027-01-07T12:00:00Z"),
    ),
  );
  assert.equal(stable.committed, 70_000_000n);
});

test("financial transaction recognizes real PostgreSQL deadlock errors, rolls back effects and bounds retries", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  let attempts = 0;
  await financialTransaction(
    database.prisma,
    { companyId: a.companyId, treasuryIds: [a.treasury.id, a.treasury.id] },
    async (tx) => {
      attempts++;
      await tx.auditEvent.create({
        data: {
          companyId: a.companyId,
          action: "RETRY_TEST",
          entityType: "Company",
          entityId: a.companyId,
        },
      });
      if (attempts < 3)
        await tx.$executeRaw`DO $retry$ BEGIN RAISE EXCEPTION USING ERRCODE = '40P01', MESSAGE = 'simulated deadlock'; END $retry$`;
    },
  );
  assert.equal(attempts, 3);
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { companyId: a.companyId, action: "RETRY_TEST" },
    }),
    1,
  );
  let rejectedAttempts = 0;
  await assert.rejects(
    financialTransaction(
      database.prisma,
      { companyId: a.companyId, treasuryIds: [a.treasury.id] },
      async (tx) => {
        rejectedAttempts++;
        await tx.$executeRaw`DO $retry$ BEGIN RAISE EXCEPTION USING ERRCODE = '40P01', MESSAGE = 'simulated deadlock'; END $retry$`;
      },
    ),
  );
  assert.equal(rejectedAttempts, 3);
});
