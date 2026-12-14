import assert from "node:assert/strict";
import { test } from "node:test";
import { createDatabase } from "../../src/plugins/database.js";
import { testEnvironment } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { companyFixture } from "../support/fixtures.js";
import { dashboardService } from "../../src/modules/dashboard/service.js";
import { observeTestBalance } from "../support/financial-fixtures.js";
import { expenseService } from "../../src/modules/expenses/service.js";
import { expenseCreateSchema } from "../../src/modules/expenses/schemas.js";
import { randomUUID } from "node:crypto";
import { parseUsdc } from "../../src/utils/money.js";

test("dashboard keeps 1000 balance, 500 allocation and 100 reservation distinct, with authorized aggregation and stale availability", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  const a = await companyFixture(database.prisma),
    b = await companyFixture(database.prisma),
    now = new Date();
  const scope = {
    companyId: a.companyId,
    membershipId: a.membership.id,
    actorUserId: a.authUserId,
    role: "ADMIN" as const,
  };
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "ACTIVE" },
  });
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { status: "ACTIVE" },
  });
  await database.prisma.categoryBudget.update({
    where: { id: a.budget.id },
    data: { monthlyLimitAtomic: 500_000_000n },
  });
  await database.prisma.spendingPolicy.update({
    where: { id: a.policy.id },
    data: { periodLimitAtomic: 1000_000_000n },
  });
  await observeTestBalance(database.prisma, a, 1000_000_000n, now);
  await expenseService(database.prisma, testEnvironment, () => now).create(
    scope,
    randomUUID(),
    expenseCreateSchema.parse({
      spendingAccountId: a.account.id,
      categoryId: a.category.id,
      amount: "100",
      recipientWalletAddress: "11111111111111111111111111111111",
    }),
  );
  const service = dashboardService(database.prisma, testEnvironment, () => now);
  const result = await service.get(scope);
  assert.equal(result.totalBalance, "1000.000000");
  assert.equal(result.pendingPayments, "100.000000");
  assert.equal(result.availableToSpend, "900.000000");
  assert.equal(result.allocatedRemaining, "500.000000");
  assert.equal(result.availableToAllocate, "500.000000");
  assert.equal(result.treasuries.length, 1);
  await assert.rejects(service.get(scope, b.treasury.id));
  await assert.rejects(service.get({ ...scope, role: "EMPLOYEE" }));
  const stale = await dashboardService(
    database.prisma,
    testEnvironment,
    () => new Date(now.getTime() + 31000),
  ).get(scope);
  assert.equal(stale.totalBalance, "1000.000000");
  assert.equal(stale.availableToSpend, null);
  assert.equal(stale.treasuries[0].observation.stale, true);
});

test("settledAt determines monthly spend while fixed authorization periods carry old pending spend; employee dashboard never reveals treasury wealth or colleagues", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  const a = await companyFixture(database.prisma),
    january = new Date("2026-02-01T02:59:00Z"),
    february = new Date("2026-02-01T03:05:00Z");
  const scope = {
    companyId: a.companyId,
    membershipId: a.membership.id,
    actorUserId: a.authUserId,
    role: "ADMIN" as const,
  };
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "ACTIVE" },
  });
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { status: "ACTIVE", authUserId: a.authUserId, createdAt: new Date("2025-01-01") },
  });
  await observeTestBalance(database.prisma, a, 100_000_000n, january);
  const service = expenseService(database.prisma, testEnvironment, () => january);
  const input = {
    spendingAccountId: a.account.id,
    categoryId: a.category.id,
    recipientWalletAddress: "11111111111111111111111111111111",
  };
  const paid = await service.create(
    scope,
    randomUUID(),
    expenseCreateSchema.parse({ ...input, amount: "80" }),
  );
  await service.create(scope, randomUUID(), expenseCreateSchema.parse({ ...input, amount: "20" }));
  await database.prisma.expense.update({
    where: { id: paid.resourceId! },
    data: { status: "CONFIRMED", settledAt: february },
  });
  await database.prisma.expenseReservation.updateMany({
    where: { expenseId: paid.resourceId! },
    data: { status: "CONSUMED", resolvedAt: february },
  });
  const before = await dashboardService(database.prisma, testEnvironment, () => january).get(scope);
  if (before.role !== "ADMIN") throw new Error();
  assert.equal(before.spentThisMonth, "0.000000");
  const after = await dashboardService(database.prisma, testEnvironment, () => february).get(scope);
  if (after.role !== "ADMIN") throw new Error();
  assert.equal(after.spentThisMonth, "80.000000");
  assert.equal(after.committedSpend, "20.000000");
  assert.equal(after.employees[0].spentThisPeriod, "0.000000");
  assert.equal(after.employees[0].remaining, "80.000000");
  assert.equal(parseUsdc(after.employees[0].employeeSpendingLimit!), 100_000_000n);
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "EMPLOYEE" },
  });
  const employee = await dashboardService(database.prisma, testEnvironment, () => february).get({
    ...scope,
    role: "EMPLOYEE",
  });
  assert.equal(employee.role, "EMPLOYEE");
  assert.ok(!("treasuries" in employee));
  assert.ok(!("totalBalance" in employee));
  assert.ok(!("employees" in employee));
  assert.equal(employee.committedSpend, "20.000000");
  assert.equal(employee.spentThisPeriod, "0.000000");
  assert.equal(employee.remaining, "80.000000");
  assert.equal(employee.spentThisMonth, "80.000000");
});
