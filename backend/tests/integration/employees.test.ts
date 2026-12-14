import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { pendingInvitationToken } from "../support/invitations.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { assertIsolation } from "../support/isolation.js";

function setup() {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const logs: string[] = [];
  const app = buildApp({
    env: testEnvironment,
    database,
    auth: fakeAuthGateway(),
    logger: {
      level: "info",
      stream: {
        write(line) {
          logs.push(line);
        },
      },
    },
  });
  return { database, app, logs };
}

test("employee creation atomically commits policy/account/assignment/invitation; normalized duplicate email rolls back inline policy and secrets stay private", async (t) => {
  const { database, app, logs } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const headers = authHeaders(a.authUserId);
  const payload = {
    name: " Employee ",
    email: "  NEW.Employee@Example.Test  ",
    department: "ADMIN",
    treasuryId: a.treasury.id,
    policy: { name: "Personal", periodLimit: "1000", allowedCategoryIds: [a.category.id] },
  };
  const response = await app.inject({ method: "POST", url: "/employees", headers, payload });
  assert.equal(response.statusCode, 201, response.body);
  const dto = response.json();
  assert.equal(dto.email, "new.employee@example.test");
  assert.equal(dto.status, "INVITED");
  assert.equal(dto.department, "ADMIN");
  assert.equal(dto.spendingAccount.employeeId, dto.id);
  assert(dto.spendingAccount.activeAssignmentId);
  assert.notEqual(dto.policyId, a.policy.id);
  const pending = await pendingInvitationToken(database.prisma, a.companyId, dto.id);
  const policyCount = await database.prisma.spendingPolicy.count({
    where: { companyId: a.companyId },
  });
  const duplicate = await app.inject({
    method: "POST",
    url: "/employees",
    headers,
    payload: { ...payload, email: "new.employee@example.test" },
  });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(
    await database.prisma.spendingPolicy.count({ where: { companyId: a.companyId } }),
    policyCount,
  );
  assert.equal(
    await database.prisma.membership.count({ where: { companyId: a.companyId } }),
    1,
    "Department ADMIN is not a privilege grant",
  );
  const invalid = await app.inject({
    method: "POST",
    url: "/employees",
    headers,
    payload: { ...payload, email: "wrong@example.test", treasuryId: b.treasury.id },
  });
  assert.equal(invalid.statusCode, 404);
  const foreignPolicy = await app.inject({
    method: "POST",
    url: "/employees",
    headers,
    payload: {
      name: "Wrong policy",
      email: "wrong@example.test",
      treasuryId: a.treasury.id,
      policyId: b.policy.id,
    },
  });
  assert.equal(foreignPolicy.statusCode, 404);
  const policyAudit = await database.prisma.auditEvent.count({
    where: { companyId: a.companyId, entityId: dto.policyId, action: "POLICY_CREATED" },
  });
  assert.equal(policyAudit, 1);
  const audit = await database.prisma.auditEvent.findMany({ where: { companyId: a.companyId } });
  const visible =
    response.body +
    duplicate.body +
    logs.join("") +
    JSON.stringify(audit) +
    JSON.stringify(pending.outbox.payload);
  assert(!visible.includes(pending.token));
  assert(!visible.includes(testEnvironment.TREASURY_KEY_ENCRYPTION_KEY));
  assert(!response.body.includes("tokenHash"));
  assert(!response.body.includes("encryptedEnvelope"));
  const activation = await app.inject({
    method: "PATCH",
    url: `/employees/${dto.id}`,
    headers,
    payload: { status: "ACTIVE" },
  });
  assert.equal(activation.json().error.code, "INVITATION_ACCEPTANCE_REQUIRED");
});

test("failure after employee/policy insert rolls back all rows and HTTP exposes no raw failure", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const a = await companyFixture(database.prisma);
  const broken = database.prisma.$extends({
    query: {
      spendingAccount: {
        async create() {
          throw new Error("account-insert-secret-sentinel");
        },
      },
    },
  });
  const app = buildApp({
    env: testEnvironment,
    database: { ...database, prisma: broken as unknown as PrismaClient },
    auth: fakeAuthGateway(),
    logger: false,
  });
  t.after(() => app.close());
  const before = await database.prisma.spendingPolicy.count({ where: { companyId: a.companyId } });
  const response = await app.inject({
    method: "POST",
    url: "/employees",
    headers: authHeaders(a.authUserId),
    payload: {
      name: "Rollback",
      email: "rollback@example.test",
      treasuryId: a.treasury.id,
      policy: { name: "Rollback policy", periodLimit: "1000", allowedCategoryIds: [a.category.id] },
    },
  });
  assert.equal(response.statusCode, 500);
  assert(!response.body.includes("account-insert-secret-sentinel"));
  assert.equal(
    await database.prisma.employee.count({
      where: { companyId: a.companyId, email: "rollback@example.test" },
    }),
    0,
  );
  assert.equal(
    await database.prisma.spendingPolicy.count({ where: { companyId: a.companyId } }),
    before,
  );
  assert.equal(await database.prisma.invitation.count({ where: { companyId: a.companyId } }), 0);
  assert.equal(await database.prisma.outboxMessage.count({ where: { companyId: a.companyId } }), 0);
});

test("administration and account reassignment preserve historical Treasury/assignment; employee reads only its own logical account", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const headers = authHeaders(a.authUserId);
  const id = randomUUID();
  await database.prisma.$transaction(async (tx) => {
    await tx.treasury.create({
      data: {
        id,
        companyId: a.companyId,
        name: "New Treasury",
        walletAddress: randomUUID(),
        tokenMint: a.treasury.tokenMint,
        signerReference: id,
      },
    });
    await tx.treasurySigner.create({
      data: { companyId: a.companyId, treasuryId: id, reference: id, encryptedEnvelope: {} },
    });
  });
  const changed = await app.inject({
    method: "PATCH",
    url: `/spending-accounts/${a.account.id}`,
    headers,
    payload: { treasuryId: id, name: "Renamed account" },
  });
  assert.equal(changed.statusCode, 200, changed.body);
  assert.equal(changed.json().treasuryId, id);
  const expense = await database.prisma.expense.findUniqueOrThrow({ where: { id: a.expense.id } });
  assert.equal(expense.treasuryId, a.treasury.id);
  assert.equal(expense.spendingAccountAssignmentId, a.assignment.id);
  assert.equal(
    await database.prisma.spendingAccountAssignment.count({
      where: { companyId: a.companyId, spendingAccountId: a.account.id },
    }),
    2,
  );
  const patch = await app.inject({
    method: "PATCH",
    url: `/employees/${a.employee.id}`,
    headers,
    payload: { department: "Finance", status: "INACTIVE" },
  });
  assert.equal(patch.statusCode, 200, patch.body);
  assert.equal(patch.json().status, "INACTIVE");
  assert.equal(patch.json().spendingAccount.id, a.account.id);
  const weekly = await database.prisma.spendingPolicy.create({
    data: {
      companyId: a.companyId,
      name: "Weekly",
      periodType: "WEEKLY",
      periodLimitAtomic: 100_000_000n,
    },
  });
  const withoutGuard = await app.inject({
    method: "PATCH",
    url: `/employees/${a.employee.id}`,
    headers,
    payload: { policyId: weekly.id },
  });
  assert.equal(withoutGuard.json().error.code, "PERIOD_TRANSITION_REQUIRED");
  const withGuard = await app.inject({
    method: "PATCH",
    url: `/employees/${a.employee.id}`,
    headers,
    payload: { policyId: weekly.id, periodTransition: { preserveConsumption: true } },
  });
  assert.equal(withGuard.statusCode, 200, withGuard.body);
  assert.equal(withGuard.json().policyId, weekly.id);
  assert.equal(
    await database.prisma.employeePeriodTransition.count({
      where: { companyId: a.companyId, employeeId: a.employee.id },
    }),
    1,
  );
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: a.expense.id } })).status,
    "APPROVED",
  );
  await assertIsolation(app, {
    userId: a.authUserId,
    ownCompanyId: a.companyId,
    otherCompanyId: b.companyId,
    requests: [
      { method: "GET", url: "/employees" },
      { method: "GET", url: `/employees/${b.employee.id}`, foreignResource: true },
      {
        method: "PATCH",
        url: `/employees/${b.employee.id}`,
        foreignResource: true,
        payload: { name: "Forbidden" },
      },
      { method: "GET", url: "/spending-accounts" },
      {
        method: "PATCH",
        url: `/spending-accounts/${b.account.id}`,
        foreignResource: true,
        payload: { treasuryId: id },
      },
    ],
  });
  const employeeUser = randomUUID();
  await database.prisma.employee.update({
    where: { id: a.employee.id },
    data: { authUserId: employeeUser, status: "ACTIVE" },
  });
  await database.prisma.membership.create({
    data: { companyId: a.companyId, authUserId: employeeUser, role: "EMPLOYEE" },
  });
  const ownHeaders = authHeaders(employeeUser);
  const own = await app.inject({ url: "/spending-accounts", headers: ownHeaders });
  assert.equal(own.json().items.length, 1);
  assert.equal(own.json().items[0].employeeId, a.employee.id);
  assert.equal(
    (
      await app.inject({
        url: `/spending-accounts?employeeId=${b.employee.id}`,
        headers: ownHeaders,
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: `/spending-accounts/${a.account.id}`,
        headers: ownHeaders,
        payload: { treasuryId: a.treasury.id },
      })
    ).statusCode,
    403,
  );
});
