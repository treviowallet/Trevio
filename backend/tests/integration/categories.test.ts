import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { assertIsolation } from "../support/isolation.js";

test("category names normalize Unicode/case per company; archive keeps budgets and expense identity; writes are audited", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const headers = authHeaders(a.authUserId);
  const payload = { name: "  Cafe\u0301  ", description: "Test category" };
  const created = await app.inject({ method: "POST", url: "/categories", headers, payload });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().name, "Café");
  const duplicate = await app.inject({
    method: "POST",
    url: "/categories",
    headers,
    payload: { name: "CAFÉ" },
  });
  assert.equal(duplicate.statusCode, 409);
  const sameOtherCompany = await app.inject({
    method: "POST",
    url: "/categories",
    headers: authHeaders(b.authUserId),
    payload,
  });
  assert.equal(sameOtherCompany.statusCode, 201);
  const invalidStatus = await app.inject({
    method: "PATCH",
    url: `/categories/${created.json().id}`,
    headers,
    payload: { status: "NEAR_LIMIT" },
  });
  assert.equal(invalidStatus.statusCode, 400);
  const archived = await app.inject({
    method: "PATCH",
    url: `/categories/${a.category.id}`,
    headers,
    payload: { name: "Archived Software", status: "INACTIVE", description: null },
  });
  assert.equal(archived.statusCode, 200, archived.body);
  assert.equal(
    (await database.prisma.categoryBudget.findUniqueOrThrow({ where: { id: a.budget.id } }))
      .categoryId,
    a.category.id,
  );
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: a.expense.id } })).categoryId,
    a.category.id,
  );
  const detail = await app.inject({ url: `/categories/${a.category.id}`, headers });
  assert.equal(detail.json().status, "INACTIVE");
  const activeOnly = await app.inject({ url: "/categories?status=ACTIVE", headers });
  assert(!activeOnly.json().items.some((row: { id: string }) => row.id === a.category.id));
  const listed = await app.inject({ url: "/categories?limit=1", headers });
  const next = await app.inject({
    url: `/categories?limit=1&cursor=${listed.json().nextCursor}`,
    headers,
  });
  assert.notEqual(next.json().items[0].id, listed.json().items[0].id);
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { companyId: a.companyId, entityType: "Category" },
    }),
    2,
  );
  await assertIsolation(app, {
    userId: a.authUserId,
    ownCompanyId: a.companyId,
    otherCompanyId: b.companyId,
    requests: [
      { method: "GET", url: "/categories" },
      { method: "POST", url: "/categories", payload: { name: "Forbidden" } },
      { method: "GET", url: `/categories/${b.category.id}`, foreignResource: true },
      {
        method: "PATCH",
        url: `/categories/${b.category.id}`,
        foreignResource: true,
        payload: { status: "INACTIVE" },
      },
    ],
  });
  assert.equal(
    (await database.prisma.category.findUniqueOrThrow({ where: { id: b.category.id } })).status,
    "ACTIVE",
  );
  await database.prisma.membership.update({
    where: { companyId_authUserId: { companyId: a.companyId, authUserId: a.authUserId } },
    data: { status: "INACTIVE" },
  });
  assert.equal((await app.inject({ url: "/categories", headers })).statusCode, 403);
});
