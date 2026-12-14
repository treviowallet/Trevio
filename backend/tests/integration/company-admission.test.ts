import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { decideCompanyAdmission } from "../../src/modules/companies/admission.js";
import { companyService } from "../../src/modules/companies/service.js";
import { lockCompanyAccess } from "../../src/modules/companies/access.js";
import { claimOutbox } from "../../src/modules/workers/leases.js";
import { runCompanyNotificationDelivery } from "../../src/modules/companies/delivery.js";
import { testEnvironment, testEnvironmentInput } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { authHeaders, fakeAuthGateway } from "../support/auth.js";
import { companyFixture } from "../support/fixtures.js";
import { invitationService } from "../../src/modules/invitations/service.js";
import { pendingInvitationToken } from "../support/invitations.js";

function database() {
  return createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
}

test("private admission CLI requires its own credential and records a real decision on the local test database", async (t) => {
  const db = database();
  t.after(() => db.close());
  const fixture = await companyFixture(db.prisma);
  const command = [
    "--import",
    "tsx",
    "scripts/company-admission.mjs",
    "--company",
    fixture.companyId,
    "--action",
    "suspend",
    "--operator",
    "test-cli",
    "--reason",
    "Local integration only",
  ];
  const run = promisify(execFile);
  await assert.rejects(
    run(process.execPath, command, {
      env: { ...process.env, ...testEnvironmentInput, OPERATOR_DATABASE_URL: "" },
    }),
  );
  assert.equal(
    (await db.prisma.company.findUniqueOrThrow({ where: { id: fixture.companyId } })).accessStatus,
    "APPROVED",
  );
  const result = await run(process.execPath, command, {
    env: { ...process.env, ...testEnvironmentInput, OPERATOR_DATABASE_URL: requireTestDatabase() },
  });
  assert.equal(JSON.parse(result.stdout.trim()).accessStatus, "SUSPENDED");
  assert.equal(
    (await db.prisma.company.findUniqueOrThrow({ where: { id: fixture.companyId } })).accessStatus,
    "SUSPENDED",
  );
});

test("invitation acceptance cannot grant membership after company suspension", async (t) => {
  const db = database();
  t.after(() => db.close());
  const fixture = await companyFixture(db.prisma);
  const invitations = invitationService(db.prisma, testEnvironment);
  await invitations.create(
    {
      companyId: fixture.companyId,
      membershipId: fixture.membership.id,
      actorUserId: fixture.authUserId,
      role: "ADMIN",
    },
    fixture.employee.id,
  );
  const { token } = await pendingInvitationToken(db.prisma, fixture.companyId, fixture.employee.id);
  await db.prisma.company.update({
    where: { id: fixture.companyId },
    data: { accessStatus: "SUSPENDED" },
  });
  const userId = randomUUID();
  await assert.rejects(
    invitations.accept({ userId, email: fixture.employee.email, emailVerified: true }, token),
    { code: "COMPANY_NOT_APPROVED" },
  );
  assert.equal(
    await db.prisma.membership.count({
      where: { companyId: fixture.companyId, authUserId: userId },
    }),
    0,
  );
});

test("new companies require verified email and expose only own onboarding until private admission", async (t) => {
  const db = database();
  const auth = fakeAuthGateway();
  const app = buildApp({ env: testEnvironment, database: db, auth, logger: false });
  t.after(() => app.close());
  const userId = randomUUID();
  const payload = { legalName: "Pending test", displayName: "Pending", timezone: "UTC" };
  const empty = await app.inject({ url: "/onboarding/companies", headers: authHeaders(userId) });
  assert.deepEqual(empty.json(), { items: [] });
  auth.currentUser = async () => ({
    userId,
    email: `${userId}@example.test`,
    emailVerified: false,
  });
  assert.equal(
    (await app.inject({ method: "POST", url: "/companies", headers: authHeaders(userId), payload }))
      .statusCode,
    403,
  );
  auth.currentUser = async () => ({ userId, email: `${userId}@example.test`, emailVerified: true });
  const response = await app.inject({
    method: "POST",
    url: "/companies",
    headers: authHeaders(userId),
    payload,
  });
  assert.equal(response.statusCode, 201);
  const companyId = response.json().id;
  assert.equal(response.json().accessStatus, "PENDING");
  assert.equal(
    await db.prisma.outboxMessage.count({ where: { companyId, kind: "COMPANY_NOTIFICATION" } }),
    1,
  );
  for (const status of ["PENDING", "REJECTED", "SUSPENDED"] as const) {
    await db.prisma.company.update({ where: { id: companyId }, data: { accessStatus: status } });
    for (const request of [
      { method: "GET" as const, url: "/treasuries" },
      {
        method: "POST" as const,
        url: "/treasuries",
        payload: { name: "Blocked" },
        headers: { "idempotency-key": randomUUID() },
      },
      { method: "POST" as const, url: "/categories", payload: { name: "Blocked" } },
    ]) {
      const denied = await app.inject({
        ...request,
        headers: { ...authHeaders(userId, companyId), ...request.headers },
      });
      assert.equal(denied.statusCode, 403, `${status} ${request.url}`);
      assert.equal(denied.json().error.code, "COMPANY_NOT_APPROVED");
    }
    assert.equal(
      (await app.inject({ url: "/onboarding/companies", headers: authHeaders(userId) })).json()
        .items[0].accessStatus,
      status,
    );
  }
  assert.deepEqual(
    (await app.inject({ url: "/onboarding/companies", headers: authHeaders(randomUUID()) })).json(),
    { items: [] },
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/companies/approve",
        headers: authHeaders(userId),
        payload: { companyId },
      })
    ).statusCode,
    404,
  );
  assert.equal(await db.prisma.treasury.count({ where: { companyId } }), 0);
});

test("private decisions are transactional, auditable, idempotent and reject invalid transitions", async (t) => {
  const db = database();
  t.after(() => db.close());
  const company = await companyService(db.prisma).create(
    { userId: randomUUID(), email: `${randomUUID()}@example.test`, emailVerified: true },
    { legalName: "Decision test", displayName: "Decision", timezone: "UTC" },
  );
  const decision = { companyId: company.id, operator: "jonathan-test", reason: "Closed pilot" };
  const results = await Promise.all(
    [1, 2].map(() => decideCompanyAdmission(db.prisma, { ...decision, action: "approve" })),
  );
  assert.equal(results.filter((r) => r.changed).length, 1);
  assert.equal(
    await db.prisma.auditEvent.count({
      where: { companyId: company.id, action: "COMPANY_ADMISSION_DECIDED" },
    }),
    1,
  );
  assert.equal(await db.prisma.outboxMessage.count({ where: { companyId: company.id } }), 2);
  await decideCompanyAdmission(db.prisma, { ...decision, action: "suspend" });
  await assert.rejects(decideCompanyAdmission(db.prisma, { ...decision, action: "reject" }), {
    code: "INVALID_ADMISSION_TRANSITION",
  });
  await decideCompanyAdmission(db.prisma, { ...decision, action: "reactivate" });
  const updated = await db.prisma.company.findUniqueOrThrow({ where: { id: company.id } });
  assert.equal(updated.accessVersion, 4);
  const audit = await db.prisma.auditEvent.findFirstOrThrow({
    where: { companyId: company.id, action: "COMPANY_ADMISSION_DECIDED" },
  });
  assert.equal((audit.after as { operator: string }).operator, decision.operator);
});

test("mutation holding company lock completes before suspension; stale operations fail afterwards", async (t) => {
  const db = database();
  t.after(() => db.close());
  const fixture = await companyFixture(db.prisma);
  let unlock!: () => void;
  let locked!: () => void;
  const waiting = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  const acquired = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const mutation = db.prisma.$transaction(async (tx) => {
    await lockCompanyAccess(tx, fixture.companyId);
    locked();
    await waiting;
    await tx.category.create({
      data: {
        companyId: fixture.companyId,
        name: "Before suspension",
        normalizedName: "before suspension",
      },
    });
  });
  await acquired;
  const suspension = decideCompanyAdmission(db.prisma, {
    companyId: fixture.companyId,
    action: "suspend",
    operator: "test",
    reason: "Concurrent test",
  });
  unlock();
  await mutation;
  await suspension;
  await assert.rejects(
    db.prisma.$transaction((tx) => lockCompanyAccess(tx, fixture.companyId)),
    { code: "COMPANY_NOT_APPROVED" },
  );
});

test("company mail survives delivery failure and resumes the same outbox even when access is blocked", async (t) => {
  const db = database();
  t.after(() => db.close());
  await db.prisma.outboxMessage.updateMany({ data: { nextRunAt: new Date("2100-01-01") } });
  const company = await companyService(db.prisma).create(
    { userId: randomUUID(), email: `${randomUUID()}@example.test`, emailVerified: true },
    { legalName: "Mail test", displayName: "Mail", timezone: "UTC" },
  );
  const lease = await claimOutbox(db.prisma, testEnvironment.WORKER_LEASE_MS);
  assert(lease);
  assert.equal(lease.companyId, company.id);
  const failure = await runCompanyNotificationDelivery(
    db.prisma,
    testEnvironment.FRONTEND_URL,
    {
      async send() {
        throw new Error("SMTP down");
      },
    },
    lease,
    new AbortController().signal,
  );
  assert.equal(failure.status, "WAITING");
  await db.prisma.outboxMessage.update({
    where: { id: lease.id },
    data: { nextRunAt: new Date(0) },
  });
  const retry = await claimOutbox(db.prisma, testEnvironment.WORKER_LEASE_MS);
  assert(retry);
  assert.equal(retry.id, lease.id);
  let sent = 0;
  const result = await runCompanyNotificationDelivery(
    db.prisma,
    testEnvironment.FRONTEND_URL,
    {
      async send(message) {
        sent++;
        assert.equal(
          message.email,
          (await db.prisma.company.findUniqueOrThrow({ where: { id: company.id } })).contactEmail,
        );
        assert.ok(message.text.includes("aguarda análise"));
      },
    },
    retry,
    new AbortController().signal,
  );
  assert.equal(result.status, "DONE");
  assert.equal(sent, 1);
  assert.equal(
    (await db.prisma.company.findUniqueOrThrow({ where: { id: company.id } })).accessStatus,
    "PENDING",
  );
});
