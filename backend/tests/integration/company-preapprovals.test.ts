import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createDatabase } from "../../src/plugins/database.js";
import { companyService } from "../../src/modules/companies/service.js";
import { preapproveEmail, revokePreapproval } from "../../src/modules/companies/preapprovals.js";
import { decideCompanyAdmission } from "../../src/modules/companies/admission.js";
import { buildApp } from "../../src/application.js";
import { testEnvironment, testEnvironmentInput } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { authHeaders, fakeAuthGateway } from "../support/auth.js";

const database = () => createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
const user = () => ({
  userId: randomUUID(),
  email: `${randomUUID()}@example.test`,
  emailVerified: true,
});
const form = { legalName: "Preapproved company", displayName: "Preapproved", timezone: "UTC" };
const approval = (email: string) => ({
  email,
  operator: "test-operator",
  reason: "Explicit test authorization",
});

test("one-use preapproval creates APPROVED with matching identity, audit and approval notification atomically", async (t) => {
  const db = database();
  t.after(() => db.close());
  const identity = user();
  const service = companyService(db.prisma);
  const authorization = await preapproveEmail(
    db.prisma,
    approval(`  ${identity.email.toUpperCase()}  `),
  );
  assert.equal(authorization.changed, true);
  assert.equal((await preapproveEmail(db.prisma, approval(identity.email))).changed, false);
  const company = await service.create(identity, form);
  assert.equal(company.accessStatus, "APPROVED");
  const consumed = await db.prisma.companyPreapproval.findUniqueOrThrow({
    where: { id: authorization.preapproval.id },
  });
  assert.equal(consumed.companyId, company.id);
  assert.ok(consumed.consumedAt);
  assert.equal(
    await db.prisma.membership.count({
      where: { companyId: company.id, authUserId: identity.userId, role: "ADMIN" },
    }),
    1,
  );
  const decisions = await db.prisma.auditEvent.findMany({
    where: { companyId: company.id, action: "COMPANY_ADMISSION_DECIDED" },
  });
  assert.equal(decisions.length, 1);
  assert.equal((decisions[0].after as Record<string, unknown>).operator, "test-operator");
  const mail = await db.prisma.outboxMessage.findMany({
    where: { companyId: company.id, kind: "COMPANY_NOTIFICATION" },
  });
  assert.equal(mail.length, 1);
  assert.equal((mail[0].payload as Record<string, unknown>).event, "APPROVED");
  assert.equal((await service.create(identity, form)).id, company.id);
  assert.equal(await db.prisma.company.count({ where: { contactEmail: identity.email } }), 1);
  await assert.rejects(service.create({ ...identity, userId: randomUUID() }, form), {
    code: "COMPANY_EMAIL_ALREADY_REGISTERED",
  });
  await assert.rejects(
    db.prisma.companyPreapproval.update({
      where: { id: consumed.id },
      data: { consumedAt: null, companyId: null },
    }),
  );
});

test("unverified and different emails cannot consume authorization; rollback leaves it usable", async (t) => {
  const db = database();
  t.after(() => db.close());
  const identity = user();
  const service = companyService(db.prisma);
  const granted = await preapproveEmail(db.prisma, approval(identity.email));
  await assert.rejects(service.create({ ...identity, emailVerified: false }, form), {
    code: "VERIFIED_EMAIL_REQUIRED",
  });
  assert.equal((await service.create(user(), form)).accessStatus, "PENDING");
  await assert.rejects(service.create({ ...identity, userId: "not-a-uuid" }, form));
  assert.equal(
    (
      await db.prisma.companyPreapproval.findUniqueOrThrow({
        where: { id: granted.preapproval.id },
      })
    ).consumedAt,
    null,
  );
  assert.equal((await service.create(identity, form)).accessStatus, "APPROVED");
});

test("one email approval immediately approves the existing pending company and repeat registration reuses it", async (t) => {
  const db = database();
  t.after(() => db.close());
  const identity = user(),
    service = companyService(db.prisma);
  const pending = await service.create(identity, form);
  assert.equal(pending.accessStatus, "PENDING");
  const accepted = await preapproveEmail(db.prisma, approval(identity.email));
  assert.equal(accepted.company?.id, pending.id);
  assert.equal(accepted.company?.accessStatus, "APPROVED");
  assert.equal(accepted.preapproval.companyId, pending.id);
  assert.equal((await service.create(identity, form)).id, pending.id);
  assert.equal((await preapproveEmail(db.prisma, approval(identity.email))).changed, false);
  assert.equal(await db.prisma.company.count({ where: { contactEmail: identity.email } }), 1);
  await assert.rejects(
    db.prisma.company.create({ data: { ...form, contactEmail: identity.email } }),
    { code: "P2002" },
  );
  assert.equal(
    await db.prisma.auditEvent.count({
      where: { companyId: pending.id, action: "COMPANY_ADMISSION_DECIDED" },
    }),
    1,
  );
  const mail = await db.prisma.outboxMessage.findMany({
    where: { companyId: pending.id, kind: "COMPANY_NOTIFICATION" },
  });
  assert.deepEqual(mail.map((x) => (x.payload as Record<string, unknown>).event).sort(), [
    "APPROVED",
    "RECEIVED",
  ]);
});

test("email approval cannot bypass rejection or suspension and creates no extra authorization", async (t) => {
  const db = database();
  t.after(() => db.close());
  const service = companyService(db.prisma);
  for (const action of ["reject", "suspend"] as const) {
    const identity = user();
    const company = await service.create(identity, form);
    if (action === "suspend") await preapproveEmail(db.prisma, approval(identity.email));
    await decideCompanyAdmission(db.prisma, {
      companyId: company.id,
      action,
      operator: "reviewer",
      reason: "Explicit access block",
    });
    const before = await db.prisma.companyPreapproval.count({ where: { email: identity.email } });
    await assert.rejects(preapproveEmail(db.prisma, approval(identity.email)), {
      code: "INVALID_ADMISSION_TRANSITION",
    });
    assert.equal(
      await db.prisma.companyPreapproval.count({ where: { email: identity.email } }),
      before,
    );
    assert.equal(
      (await service.create(identity, form)).accessStatus,
      action === "reject" ? "REJECTED" : "SUSPENDED",
    );
  }
});

test("concurrent creates consume one authorization only; revocation and consumption serialize", async (t) => {
  const db = database();
  t.after(() => db.close());
  const identity = user();
  const service = companyService(db.prisma);
  await preapproveEmail(db.prisma, approval(identity.email));
  const companies = await Promise.all([
    service.create(identity, form),
    service.create(identity, form),
  ]);
  assert.deepEqual(
    companies.map((c) => c.accessStatus),
    ["APPROVED", "APPROVED"],
  );
  assert.equal(companies[0].id, companies[1].id);
  const other = user();
  await preapproveEmail(db.prisma, approval(other.email));
  const [revoked, created] = await Promise.all([
    revokePreapproval(db.prisma, approval(other.email)),
    service.create(other, form),
  ]);
  assert.equal(created.accessStatus, revoked.changed ? "PENDING" : "APPROVED");
});

test("revocation preserves history and does not suspend companies or permit reactivation by runtime", async (t) => {
  const db = database();
  t.after(() => db.close());
  const identity = user();
  const service = companyService(db.prisma);
  const granted = await preapproveEmail(db.prisma, approval(identity.email));
  const revoked = await revokePreapproval(db.prisma, {
    ...approval(identity.email),
    operator: "reviewer",
    reason: "Withdrawn before signup",
  });
  assert.equal(revoked.changed, true);
  assert.equal(revoked.preapproval?.revokedBy, "reviewer");
  assert.equal((await service.create(identity, form)).accessStatus, "PENDING");
  await assert.rejects(
    db.prisma.companyPreapproval.update({
      where: { id: granted.preapproval.id },
      data: { revokedAt: null, revokedBy: null, revocationReason: null },
    }),
  );
  const next = await preapproveEmail(db.prisma, approval(identity.email));
  assert.notEqual(next.preapproval.id, granted.preapproval.id);
  await assert.rejects(
    db.prisma.companyPreapproval.update({
      where: { id: next.preapproval.id },
      data: { revokedAt: new Date() },
    }),
  );
});

test("public requests cannot supply approval email/status or create a preapproval", async (t) => {
  const db = database(),
    identity = user();
  const granted = await preapproveEmail(db.prisma, approval(identity.email));
  const auth = fakeAuthGateway();
  auth.currentUser = async () => identity;
  const app = buildApp({ env: testEnvironment, database: db, auth, logger: false });
  t.after(() => app.close());
  for (const fields of [
    { email: identity.email },
    { contactEmail: identity.email },
    { accessStatus: "APPROVED" },
  ]) {
    const result = await app.inject({
      method: "POST",
      url: "/companies",
      headers: authHeaders(identity.userId),
      payload: { ...form, ...fields },
    });
    assert.equal(result.statusCode, 400);
  }
  const forbidden = await app.inject({
    method: "POST",
    url: "/companies/preapprovals",
    headers: authHeaders(identity.userId),
    payload: approval(identity.email),
  });
  assert.equal(forbidden.statusCode, 404);
  assert.equal(
    (
      await db.prisma.companyPreapproval.findUniqueOrThrow({
        where: { id: granted.preapproval.id },
      })
    ).consumedAt,
    null,
  );
  const accepted = await app.inject({
    method: "POST",
    url: "/companies",
    headers: authHeaders(identity.userId),
    payload: form,
  });
  assert.equal(accepted.statusCode, 201);
  assert.equal(accepted.json().accessStatus, "APPROVED");
  const onboarding = await app.inject({
    url: "/onboarding/companies",
    headers: authHeaders(identity.userId),
  });
  assert.equal(onboarding.statusCode, 200);
  assert.ok(
    onboarding
      .json()
      .items.every((row: { accessStatus: string }) => row.accessStatus === "APPROVED"),
  );
});

test("operator CLI lists, preapproves and revokes using only its explicit private database credential", async () => {
  const email = user().email,
    run = promisify(execFile);
  const env = {
    ...process.env,
    ...testEnvironmentInput,
    OPERATOR_DATABASE_URL: requireTestDatabase(),
  };
  const cli = async (args: string[]) =>
    JSON.parse(
      (
        await run(process.execPath, ["--import", "tsx", "scripts/company-admission.mjs", ...args], {
          env,
        })
      ).stdout.trim(),
    );
  await assert.rejects(
    run(process.execPath, ["--import", "tsx", "scripts/company-admission.mjs", "--list"], {
      env: { ...env, OPERATOR_DATABASE_URL: "" },
    }),
  );
  const created = await cli([
    "--action",
    "approve",
    "--email",
    email,
    "--operator",
    "test-cli",
    "--reason",
    "Test only",
  ]);
  assert.equal(created.changed, true);
  assert.equal(created.company, null);
  const listed = await cli(["--list-approvals"]);
  assert.ok(listed.items.some((row: { email: string }) => row.email === email));
  const companies = await cli(["--list", "--status", "PENDING"]);
  assert.ok(
    companies.items.every((row: { accessStatus: string }) => row.accessStatus === "PENDING"),
  );
  const revoked = await cli([
    "--action",
    "revoke-preapproval",
    "--email",
    email,
    "--operator",
    "test-cli",
    "--reason",
    "Test finished",
  ]);
  assert.equal(revoked.changed, true);
});
