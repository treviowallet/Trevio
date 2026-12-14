import assert from "node:assert/strict";
import { test } from "node:test";
import { createDatabase } from "../../src/plugins/database.js";
import { testEnvironment } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { companyFixture } from "../support/fixtures.js";
import { buildApp } from "../../src/application.js";
import { authHeaders, fakeAuthGateway } from "../support/auth.js";
import { transactionService } from "../../src/modules/transactions/service.js";
import { transactionQuerySchema } from "../../src/modules/transactions/schemas.js";

test("financial list/detail/activity uses one business row, scoped microsecond-stable cursor and civil date ranges; employee never sees global metrics or colleagues", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma),
    b = await companyFixture(database.prisma);
  const scope = {
    companyId: a.companyId,
    membershipId: a.membership.id,
    actorUserId: a.authUserId,
    role: "ADMIN" as const,
  };
  await database.prisma
    .$executeRaw`UPDATE trevio.expenses SET created_at='2026-03-02T05:00:00.123456Z'::timestamptz WHERE id=${a.expense.id}::uuid`;
  await database.prisma
    .$executeRaw`UPDATE trevio.topup_orders SET created_at='2026-03-02T05:00:00.123456Z'::timestamptz WHERE id=${a.order.id}::uuid`;
  const headers = authHeaders(a.authUserId),
    first = await app.inject({ url: "/transactions?limit=1", headers });
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(first.json().items.length, 1);
  const next = await app.inject({
    url: `/transactions?limit=1&cursor=${encodeURIComponent(first.json().nextCursor)}`,
    headers,
  });
  assert.equal(next.statusCode, 200, next.body);
  assert.notEqual(first.json().items[0].id, next.json().items[0].id);
  assert.equal(next.json().nextCursor, null);
  const activity = await app.inject({ url: `/treasuries/${a.treasury.id}/activity`, headers });
  assert.equal(activity.json().items.length, 2);
  const detail = await app.inject({
    url: `/transactions/EXPENSE_PAYMENT:${a.expense.id}`,
    headers,
  });
  assert.equal(detail.statusCode, 200, detail.body);
  assert.equal(detail.json().amount, "1.000000");
  assert.equal(detail.json().movementConfirmed, false);
  assert.equal(
    (await app.inject({ url: `/transactions/EXPENSE_PAYMENT:${b.expense.id}`, headers }))
      .statusCode,
    404,
  );
  assert.equal(
    (await app.inject({ url: `/transactions?treasuryId=${b.treasury.id}`, headers })).statusCode,
    404,
  );
  assert.equal(
    (await app.inject({ url: "/transactions?range=7D&from=2026-01-01T00:00:00Z", headers }))
      .statusCode,
    400,
  );
  assert.equal(
    (
      await app.inject({
        url: `/treasuries/${a.treasury.id}/activity?treasuryId=${b.treasury.id}`,
        headers,
      })
    ).statusCode,
    400,
  );
  await database.prisma.company.update({
    where: { id: a.companyId },
    data: { timezone: "America/New_York" },
  });
  await database.prisma.topUpOrder.update({
    where: { id: a.order.id },
    data: { createdAt: new Date("2026-03-02T04:59:59.999Z") },
  });
  const service = transactionService(database.prisma, () => new Date("2026-03-08T10:00:00Z"));
  assert.equal(
    (await service.list(scope, transactionQuerySchema.parse({ range: "7D" }))).items.length,
    1,
  );
  for (const range of ["30D", "90D"])
    assert.equal(
      (await service.list(scope, transactionQuerySchema.parse({ range }))).items.length,
      2,
    );
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { authUserId: a.authUserId, status: "ACTIVE" },
  });
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "EMPLOYEE" },
  });
  const employee = await app.inject({ url: "/transactions", headers });
  assert.equal(employee.json().items.length, 1);
  assert.equal(employee.json().items[0].employeeId, a.employee.id);
  assert.equal(
    (await app.inject({ url: `/transactions/SANDBOX_TOPUP:${a.order.id}`, headers })).statusCode,
    404,
  );
  const colleague = await database.prisma.employee.create({
    data: { companyId: a.companyId, name: "Private colleague", email: "colleague@example.test" },
  });
  assert.equal(
    (await app.inject({ url: `/transactions?employeeId=${colleague.id}`, headers })).statusCode,
    404,
  );
  const dashboard = await app.inject({ url: "/dashboard", headers });
  assert.equal(dashboard.statusCode, 200, dashboard.body);
  assert.equal(dashboard.json().role, "EMPLOYEE");
  assert.ok(!("totalBalance" in dashboard.json()));
  assert.ok(!("employees" in dashboard.json()));
  assert.ok(!dashboard.body.includes("Private colleague"));
});

test("CSV shares list scope/filters, escapes formula and multiline text, keeps exact amounts and errors instead of silent truncation", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma),
    b = await companyFixture(database.prisma),
    headers = authHeaders(a.authUserId);
  await database.prisma.expense.update({
    where: { id: a.expense.id },
    data: { merchantName: '=formula("x"),\r\nnext' },
  });
  const filters = `treasuryId=${a.treasury.id}&kind=EXPENSE_PAYMENT`;
  const list = await app.inject({ url: `/transactions?${filters}`, headers });
  const csv = await app.inject({ url: `/transactions/export?${filters}`, headers });
  assert.equal(csv.statusCode, 200, csv.body);
  assert.match(csv.headers["content-type"] as string, /text\/csv/);
  assert.ok(csv.body.includes(list.json().items[0].id));
  assert.ok(csv.body.includes('"1.000000"'));
  assert.ok(csv.body.includes('"\'=formula(""x""),\r\nnext"'));
  assert.ok(!csv.body.includes(b.expense.id));
  assert.equal(
    (await app.inject({ url: "/transactions/export?maxRows=1", headers })).statusCode,
    413,
  );
  assert.equal(
    (await app.inject({ url: "/transactions/export?maxRows=10001", headers })).statusCode,
    400,
  );
  assert.equal(
    (await app.inject({ url: `/transactions/export?treasuryId=${b.treasury.id}`, headers }))
      .statusCode,
    404,
  );
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { authUserId: a.authUserId },
  });
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "EMPLOYEE" },
  });
  const own = await app.inject({ url: "/transactions/export", headers });
  assert.equal(own.statusCode, 200);
  assert.ok(own.body.includes(a.expense.id));
  assert.ok(!own.body.includes(a.order.id));
  assert.ok(!own.body.includes(b.expense.id));
});
