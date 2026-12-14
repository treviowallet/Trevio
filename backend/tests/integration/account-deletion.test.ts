import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { ApiError } from "../../src/plugins/errors.js";
import { testEnvironment } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { companyFixture } from "../support/fixtures.js";
import type { AccountDeletionGateway } from "../../src/gateways/account-deletion.js";

function setup() {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const deleted: string[] = [];
  let providerFails = false;
  const gateway: AccountDeletionGateway = {
    available: () => true,
    async verifyPassword(_email, password) {
      if (password !== "synthetic-current-password")
        throw new ApiError(403, "ACCOUNT_PASSWORD_INVALID", "Invalid password");
    },
    async deleteIdentity(userId) {
      if (providerFails) throw new Error("private-provider-sentinel");
      deleted.push(userId);
    },
  };
  const app = buildApp({
    env: testEnvironment,
    database,
    auth: fakeAuthGateway(),
    accountDeletion: gateway,
    logger: false,
  });
  const remove = (userId: string, body: object = {}) =>
    app.inject({
      method: "DELETE",
      url: "/me/account",
      headers: authHeaders(userId),
      payload: {
        confirmationEmail: `${userId}@example.test`,
        password: "synthetic-current-password",
        ...body,
      },
    });
  return {
    app,
    prisma: database.prisma,
    deleted,
    remove,
    fail: (value: boolean) => {
      providerFails = value;
    },
  };
}

test("account deletion requires own email/password, blocks old tokens and cannot reactivate a deleted identity", async (t) => {
  const s = setup();
  t.after(() => s.app.close());
  const user = randomUUID(),
    other = randomUUID();
  await s.prisma.userProfile.create({ data: { authUserId: user, fullName: "Synthetic user" } });
  await s.prisma.userProfile.create({ data: { authUserId: other, fullName: "Other user" } });
  assert.equal(
    (await s.remove(user, { confirmationEmail: `${other}@example.test` })).statusCode,
    400,
  );
  assert.equal((await s.remove(user, { password: "wrong" })).statusCode, 403);
  assert.equal(await s.prisma.accountDeletion.count({ where: { authUserId: user } }), 0);
  const result = await s.remove(user);
  assert.equal(result.statusCode, 200, result.body);
  assert.deepEqual(result.json(), { status: "DELETED" });
  assert.deepEqual(s.deleted, [user]);
  assert.equal(await s.prisma.userProfile.findUnique({ where: { authUserId: user } }), null);
  assert.ok(await s.prisma.userProfile.findUnique({ where: { authUserId: other } }));
  assert.equal(
    (await s.app.inject({ method: "GET", url: "/me/profile", headers: authHeaders(user) }))
      .statusCode,
    401,
  );
  const retried = await s.remove(user);
  assert.equal(retried.statusCode, 200);
  assert.deepEqual(s.deleted, [user]);
  await assert.rejects(
    s.prisma.userProfile.create({ data: { authUserId: user, fullName: "Cannot return" } }),
  );
});

test("account deletion preserves last administrator and wallet custody; another admin permits a wallet-free exit", async (t) => {
  const s = setup();
  t.after(() => s.app.close());
  const user = randomUUID();
  const company = await s.prisma.company.create({
    data: {
      legalName: "Synthetic",
      displayName: "Synthetic",
      timezone: "UTC",
      contactEmail: `${user}@example.test`,
    },
  });
  const membership = await s.prisma.membership.create({
    data: { companyId: company.id, authUserId: user, role: "ADMIN" },
  });
  const blocked = await s.remove(user);
  assert.equal(blocked.statusCode, 409, blocked.body);
  assert.equal(blocked.json().error.code, "ACCOUNT_LAST_ADMIN");
  assert.equal(await s.prisma.accountDeletion.findUnique({ where: { authUserId: user } }), null);
  const another = randomUUID();
  await s.prisma.membership.create({
    data: { companyId: company.id, authUserId: another, role: "ADMIN" },
  });
  assert.equal((await s.remove(user)).statusCode, 200);
  assert.equal(
    (await s.prisma.membership.findUniqueOrThrow({ where: { id: membership.id } })).status,
    "INACTIVE",
  );
  await assert.rejects(
    s.prisma.membership.update({ where: { id: membership.id }, data: { status: "ACTIVE" } }),
  );
  assert.equal(
    (await s.prisma.company.findUniqueOrThrow({ where: { id: company.id } })).accessStatus,
    "PENDING",
  );
  const fixture = await companyFixture(s.prisma);
  const wallet = await s.remove(fixture.authUserId);
  assert.equal(wallet.statusCode, 409, wallet.body);
  assert.equal(wallet.json().error.code, "ACCOUNT_WALLET_HANDOVER_REQUIRED");
  assert.equal(s.deleted.includes(fixture.authUserId), false);
});

test("provider failure leaves a durable blocked request, preserving employee/financial history and allowing a safe retry", async (t) => {
  const s = setup();
  t.after(() => s.app.close());
  const fixture = await companyFixture(s.prisma);
  const user = randomUUID();
  await s.prisma.membership.create({
    data: { companyId: fixture.companyId, authUserId: user, role: "EMPLOYEE" },
  });
  await s.prisma.employee.update({
    where: { id: fixture.employee.id },
    data: { authUserId: user, status: "ACTIVE" },
  });
  s.fail(true);
  const result = await s.remove(user);
  assert.equal(result.statusCode, 202, result.body);
  assert.deepEqual(result.json(), { status: "PENDING" });
  assert.ok(await s.prisma.accountDeletion.findUnique({ where: { authUserId: user } }));
  assert.equal(
    (await s.prisma.employee.findUniqueOrThrow({ where: { id: fixture.employee.id } })).status,
    "INACTIVE",
  );
  assert.ok(await s.prisma.expense.findUnique({ where: { id: fixture.expense.id } }));
  assert.equal(
    (
      await s.app.inject({
        method: "GET",
        url: "/onboarding/companies",
        headers: authHeaders(user),
      })
    ).json().error.code,
    "ACCOUNT_DELETED",
  );
  assert.ok(
    await s.prisma.membership.findFirst({
      where: { companyId: fixture.companyId, authUserId: fixture.authUserId, status: "ACTIVE" },
    }),
  );
  s.fail(false);
  assert.equal((await s.remove(user)).statusCode, 200);
  assert.deepEqual(s.deleted, [user]);
  assert.ok(
    (await s.prisma.accountDeletion.findUniqueOrThrow({ where: { authUserId: user } })).completedAt,
  );
});

test("concurrent administrator deletions cannot orphan a company", async (t) => {
  const s = setup();
  t.after(() => s.app.close());
  const one = randomUUID(),
    two = randomUUID();
  const company = await s.prisma.company.create({
    data: {
      legalName: "Concurrent",
      displayName: "Concurrent",
      timezone: "UTC",
      contactEmail: `${one}@example.test`,
    },
  });
  await s.prisma.membership.createMany({
    data: [one, two].map((authUserId) => ({
      companyId: company.id,
      authUserId,
      role: "ADMIN" as const,
    })),
  });
  await s.app.ready();
  const results = await Promise.all([s.remove(one), s.remove(two)]);
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(
    await s.prisma.membership.count({
      where: { companyId: company.id, role: "ADMIN", status: "ACTIVE" },
    }),
    1,
  );
  assert.equal(s.deleted.length, 1);
});

test("account deletion rejects anonymous and tampered bodies and applies its own attempt limit", async (t) => {
  const s = setup();
  t.after(() => s.app.close());
  const user = randomUUID();
  const anonymous = await s.app.inject({
    method: "DELETE",
    url: "/me/account",
    payload: { confirmationEmail: `${user}@example.test`, password: "synthetic-current-password" },
  });
  assert.equal(anonymous.statusCode, 401);
  assert.equal((await s.remove(user, { userId: randomUUID() })).statusCode, 400);
  for (let i = 0; i < 3; i++) await s.remove(user, { password: "wrong" });
  const limited = await s.remove(user);
  assert.equal(limited.statusCode, 429, limited.body);
  assert.equal(await s.prisma.accountDeletion.findUnique({ where: { authUserId: user } }), null);
  assert.deepEqual(s.deleted, []);
});
