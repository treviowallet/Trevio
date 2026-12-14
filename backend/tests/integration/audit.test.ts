import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { observeTestBalance } from "../support/financial-fixtures.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";

test("administrative changes and sandbox confirmation audit the actor/company without rewriting financial history", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  await observeTestBalance(database.prisma, a, 100_000_000n, new Date());
  const original = await database.prisma.expenseEvaluation.findUniqueOrThrow({
    where: { id: a.evaluation.id },
  });
  const originalExpense = await database.prisma.expense.findUniqueOrThrow({
    where: { id: a.expense.id },
  });
  const originalAssignment = await database.prisma.spendingAccountAssignment.findUniqueOrThrow({
    where: { id: a.assignment.id },
  });
  const headers = authHeaders(a.authUserId);
  for (const [url, payload] of [
    [`/policies/${a.policy.id}`, { overageAllowance: "10" }],
    [`/category-budgets/${a.budget.id}`, { monthlyLimit: "80" }],
    [`/spending-accounts/${a.account.id}`, { name: "Audited account" }],
  ] as const) {
    const response = await app.inject({ method: "PATCH", url, headers, payload });
    assert.equal(response.statusCode, 200, response.body);
  }
  const invite = await app.inject({
    method: "POST",
    url: `/employees/${a.employee.id}/invitations`,
    headers,
  });
  assert.equal(invite.statusCode, 201, invite.body);
  const inactive = await app.inject({
    method: "PATCH",
    url: `/employees/${a.employee.id}`,
    headers,
    payload: { status: "INACTIVE" },
  });
  assert.equal(inactive.statusCode, 200, inactive.body);
  const event = await app.inject({
    method: "POST",
    url: `/sandbox/topup-orders/${a.order.id}/events`,
    headers,
    payload: { eventId: randomUUID(), type: "PAYMENT_CONFIRMED", fiatAmount: "5000.00" },
  });
  assert.equal(event.statusCode, 200, event.body);
  const audits = await database.prisma.auditEvent.findMany({ where: { companyId: a.companyId } });
  for (const action of [
    "POLICY_UPDATED",
    "CATEGORY_BUDGET_UPDATED",
    "SPENDING_ACCOUNT_UPDATED",
    "EMPLOYEE_UPDATED",
    "INVITATION_CREATED",
    "INVITATION_REVOKED",
    "TOPUP_PAYMENT_CONFIRMED",
  ]) {
    const row = audits.find((audit) => audit.action === action);
    assert(row, action);
    assert.equal(row.actorUserId, a.authUserId);
    assert.equal(row.companyId, a.companyId);
    assert(row.entityId);
    assert(row.after);
    if (action.endsWith("UPDATED")) assert(row.before);
  }
  assert.deepEqual(
    await database.prisma.expenseEvaluation.findUniqueOrThrow({ where: { id: a.evaluation.id } }),
    original,
  );
  assert.deepEqual(
    await database.prisma.expense.findUniqueOrThrow({ where: { id: a.expense.id } }),
    originalExpense,
  );
  assert.deepEqual(
    await database.prisma.spendingAccountAssignment.findUniqueOrThrow({
      where: { id: a.assignment.id },
    }),
    originalAssignment,
  );
  const visible = JSON.stringify(audits);
  for (const field of [
    "tokenHash",
    "encryptedEnvelope",
    "signedTransaction",
    "privateKey",
    "access_token",
    "refresh_token",
  ])
    assert(!visible.includes(field), field);
});
