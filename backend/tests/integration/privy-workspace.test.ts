import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { testEnvironment } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { authHeaders, fakeAuthGateway } from "../support/auth.js";
import { companyFixture } from "../support/fixtures.js";

test("normal API requires approved company ADMIN before contacting Privy", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const fixture = await companyFixture(database.prisma);
  let calls = 0;
  const app = buildApp({
    env: testEnvironment,
    database,
    logger: false,
    auth: fakeAuthGateway(),
    privyIdentity: {
      verifyLink: async () => {
        calls++;
      },
    },
    privyWalletProof: {
      wallet: async () => {
        throw new Error("Unexpected wallet mutation");
      },
      preparePolicy: async () => {
        throw new Error("Unexpected policy mutation");
      },
    },
  });
  t.after(() => app.close());
  const request = () =>
    app.inject({
      method: "POST",
      url: "/onboarding/privy/identity",
      headers: authHeaders(fixture.authUserId, fixture.companyId),
      payload: { privyUserId: "did:privy:workspace-admin" },
    });
  assert.equal((await request()).statusCode, 200);
  assert.equal(calls, 1);
  await database.prisma.membership.update({
    where: { id: fixture.membership.id },
    data: { role: "EMPLOYEE" },
  });
  assert.equal((await request()).statusCode, 403);
  assert.equal(calls, 1);
  const wallet = await app.inject({
    method: "POST",
    url: "/onboarding/privy/wallet",
    headers: authHeaders(fixture.authUserId, fixture.companyId),
    payload: { privyUserId: "did:privy:workspace-admin", action: "prepare" },
  });
  assert.equal(wallet.statusCode, 403);
  const transactionPolicy = () =>
    app.inject({
      method: "POST",
      url: "/onboarding/privy/wallet",
      headers: authHeaders(fixture.authUserId, fixture.companyId),
      payload: { privyUserId: "did:privy:workspace-admin", action: "prepare-transaction-policy" },
    });
  assert.equal((await transactionPolicy()).statusCode, 403);
  assert.equal(calls, 1);
  await database.prisma.membership.update({
    where: { id: fixture.membership.id },
    data: { role: "ADMIN" },
  });
  await database.prisma.company.update({
    where: { id: fixture.companyId },
    data: { accessStatus: "SUSPENDED" },
  });
  assert.equal((await request()).statusCode, 403);
  assert.equal((await transactionPolicy()).statusCode, 403);
  assert.equal(calls, 1);
});
