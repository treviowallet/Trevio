import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { companyService } from "../../src/modules/companies/service.js";
import { createDatabase } from "../../src/plugins/database.js";
import { companyFixture } from "../support/fixtures.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { assertIsolation } from "../support/isolation.js";
import { accessControl } from "../../src/plugins/auth.js";
import { ApiError } from "../../src/plugins/errors.js";
import { z } from "zod";
import { decideCompanyAdmission } from "../../src/modules/companies/admission.js";

function setup() {
  const env = { ...testEnvironment, DATABASE_URL: requireTestDatabase() };
  const database = createDatabase(env);
  const app = buildApp({ env, database, auth: fakeAuthGateway(), logger: false });
  return { database, app };
}

test("onboarding creates company/ADMIN/audit atomically without prior membership and rollback leaves no orphan", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const userId = randomUUID();
  const payload = { legalName: "New company", displayName: "New", timezone: "America/Sao_Paulo" };
  const created = await app.inject({
    method: "POST",
    url: "/companies",
    headers: authHeaders(userId),
    payload,
  });
  assert.equal(created.statusCode, 201);
  const companyId = created.json().id;
  const membership = await database.prisma.membership.findUniqueOrThrow({
    where: { companyId_authUserId: { companyId, authUserId: userId } },
  });
  assert.equal(membership.role, "ADMIN");
  assert.equal(
    await database.prisma.auditEvent.count({ where: { companyId, action: "COMPANY_CREATED" } }),
    1,
  );
  const get = await app.inject({ url: "/company", headers: authHeaders(userId) });
  assert.equal(get.statusCode, 403);
  assert.equal(created.json().accessStatus, "PENDING");
  const onboarding = await app.inject({
    url: "/onboarding/companies",
    headers: authHeaders(userId),
  });
  assert.equal(onboarding.json().items[0].id, companyId);
  await decideCompanyAdmission(database.prisma, {
    companyId,
    action: "approve",
    operator: "test-operator",
    reason: "Pilot test",
  });
  const patch = await app.inject({
    method: "PATCH",
    url: "/company",
    headers: authHeaders(userId),
    payload: { timezone: "UTC" },
  });
  assert.equal(patch.statusCode, 200);
  assert.equal(patch.json().timezone, "UTC");
  const name = `rollback-${randomUUID()}`;
  await assert.rejects(
    companyService(database.prisma).create(
      { userId: "invalid-uuid", email: "test@example.test", emailVerified: true },
      { ...payload, legalName: name },
    ),
  );
  assert.equal(await database.prisma.company.count({ where: { legalName: name } }), 0);
  const badZone = await app.inject({
    method: "POST",
    url: "/companies",
    headers: authHeaders(userId),
    payload: { ...payload, timezone: "+03:00" },
  });
  assert.equal(badZone.statusCode, 400);
});

test("multiple active memberships require explicit selection and never fallback", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  await database.prisma.membership.create({
    data: { companyId: b.companyId, authUserId: a.authUserId, role: "EMPLOYEE" },
  });
  const missing = await app.inject({ url: "/company", headers: authHeaders(a.authUserId) });
  assert.equal(missing.statusCode, 400);
  assert.equal(missing.json().error.code, "COMPANY_SELECTION_REQUIRED");
  const selected = await app.inject({
    url: "/company",
    headers: authHeaders(a.authUserId, a.companyId),
  });
  assert.equal(selected.json().id, a.companyId);
  const unknown = await app.inject({
    url: "/company",
    headers: authHeaders(a.authUserId, randomUUID()),
  });
  assert.equal(unknown.statusCode, 403);
  const invalid = await app.inject({
    url: "/company",
    headers: authHeaders(a.authUserId, "not-uuid"),
  });
  assert.equal(invalid.statusCode, 400);
});

test("reusable isolation suite denies known foreign resource UUIDs for scoped read/write", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const access = accessControl(fakeAuthGateway(), database.prisma);
  // Test harness routes exercise the access/repository contract, not business endpoints.
  app.get(
    "/test-resources/:id",
    { schema: { params: z.object({ id: z.uuid() }) } },
    async (request) => {
      const scope = await access.admin(request);
      const employee = await database.prisma.employee.findFirst({
        where: { companyId: scope.companyId, id: (request.params as { id: string }).id },
      });
      if (!employee) throw new ApiError(404, "NOT_FOUND", "Resource not found");
      return { id: employee.id, name: employee.name };
    },
  );
  app.patch(
    "/test-resources/:id",
    { schema: { params: z.object({ id: z.uuid() }), body: z.object({ name: z.string() }) } },
    async (request) => {
      const scope = await access.admin(request);
      const changed = await database.prisma.employee.updateMany({
        where: { companyId: scope.companyId, id: (request.params as { id: string }).id },
        data: { name: (request.body as { name: string }).name },
      });
      if (!changed.count) throw new ApiError(404, "NOT_FOUND", "Resource not found");
      return { changed: true };
    },
  );
  await assertIsolation(app, {
    userId: a.authUserId,
    ownCompanyId: a.companyId,
    otherCompanyId: b.companyId,
    requests: [
      { method: "GET", url: `/test-resources/${b.employee.id}`, foreignResource: true },
      {
        method: "PATCH",
        url: `/test-resources/${b.employee.id}`,
        payload: { name: "Forbidden" },
        foreignResource: true,
      },
    ],
  });
  assert.equal(
    (await database.prisma.employee.findUniqueOrThrow({ where: { id: b.employee.id } })).name,
    b.employee.name,
  );
});

test("membership controls permissions, foreign selectors and inactive access; timezone history stays fixed", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  await assertIsolation(app, {
    userId: a.authUserId,
    ownCompanyId: a.companyId,
    otherCompanyId: b.companyId,
    requests: [
      { method: "GET", url: "/company" },
      { method: "PATCH", url: "/company", payload: { displayName: "Forbidden" } },
    ],
  });
  assert.equal(
    (await database.prisma.company.findUniqueOrThrow({ where: { id: b.companyId } })).displayName,
    "Test",
  );
  const timezone = await app.inject({
    method: "PATCH",
    url: "/company",
    headers: authHeaders(a.authUserId),
    payload: { timezone: "UTC" },
  });
  assert.equal(timezone.statusCode, 409);
  assert.equal(timezone.json().error.code, "TIMEZONE_MIGRATION_REQUIRED");
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "EMPLOYEE" },
  });
  const denied = await app.inject({
    method: "PATCH",
    url: "/company",
    headers: { ...authHeaders(a.authUserId), "x-user-role": "ADMIN" },
    payload: { displayName: "Forbidden" },
  });
  assert.equal(denied.statusCode, 403);
  const ownRead = await app.inject({ url: "/company", headers: authHeaders(a.authUserId) });
  assert.equal(ownRead.statusCode, 200);
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { status: "INACTIVE" },
  });
  assert.equal(
    (await app.inject({ url: "/company", headers: authHeaders(a.authUserId) })).statusCode,
    403,
  );
  assert.equal(
    (await app.inject({ url: "/company", headers: { authorization: "Bearer malformed" } }))
      .statusCode,
    401,
  );
});
