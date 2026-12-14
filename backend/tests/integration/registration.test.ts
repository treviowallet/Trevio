import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { testEnvironment } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { companyFixture } from "../support/fixtures.js";

const details = {
  countryCode: "BR",
  taxId: "12.345.678/0001-95",
  businessEmail: "finance@example.test",
  businessPhone: "+55 11 91234 5678",
  addressLine1: "Synthetic street, 12",
  addressLine2: "",
  city: "Test city",
  region: "SP",
  postalCode: "01000-000",
  website: "https://example.test",
  industry: "Technology",
};
const companyFields = {
  legalName: "Registration test Ltd",
  displayName: "Registration test",
  timezone: "America/Sao_Paulo",
};

test("personal profile uses authenticated identity, survives reload and cannot assign business roles", async (t) => {
  const db = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const auth = fakeAuthGateway();
  const currentUser = auth.currentUser;
  let verified = true;
  auth.currentUser = async (token) => ({ ...(await currentUser(token)), emailVerified: verified });
  const app = buildApp({ env: testEnvironment, database: db, auth, logger: false });
  t.after(() => app.close());
  const user = randomUUID();
  const call = (method: "GET" | "PATCH", payload?: object, identity = user) =>
    app.inject({
      method,
      url: "/me/profile",
      headers: authHeaders(identity),
      ...(payload ? { payload } : {}),
    });
  assert.deepEqual((await call("GET")).json(), { profile: null });
  const saved = await call("PATCH", {
    fullName: "  Test Person  ",
    jobTitle: "Finance",
    phone: "+55 11 91234 5678",
  });
  assert.equal(saved.statusCode, 200, saved.body);
  assert.equal(saved.json().profile.fullName, "Test Person");
  assert.deepEqual((await call("GET")).json(), saved.json());
  assert.deepEqual((await call("GET", undefined, randomUUID())).json(), { profile: null });
  assert.equal(
    (await call("PATCH", { fullName: "Intruder", authUserId: randomUUID(), role: "ADMIN" }))
      .statusCode,
    400,
  );
  verified = false;
  assert.equal((await call("PATCH", { fullName: "Not verified" })).statusCode, 403);
  assert.equal(await db.prisma.membership.count({ where: { authUserId: user } }), 0);
});

test("company registration persists atomically, permits pending ADMIN edits, isolates details and detects stale edits", async (t) => {
  const db = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({
    env: testEnvironment,
    database: db,
    auth: fakeAuthGateway(),
    logger: false,
  });
  t.after(() => app.close());
  const user = randomUUID();
  const created = await app.inject({
    method: "POST",
    url: "/companies",
    headers: authHeaders(user),
    payload: { ...companyFields, registrationDetails: details },
  });
  assert.equal(created.statusCode, 201, created.body);
  const company = created.json();
  assert.equal(company.accessStatus, "PENDING");
  const url = `/onboarding/companies/${company.id}/registration`;
  const read = await app.inject({ method: "GET", url, headers: authHeaders(user) });
  assert.equal(read.statusCode, 200, read.body);
  assert.equal(read.json().registrationDetails.taxId, details.taxId);
  const summary = await app.inject({
    method: "GET",
    url: "/onboarding/companies",
    headers: authHeaders(user),
  });
  assert.equal(summary.json().items[0].registrationComplete, true);
  assert(!summary.body.includes(details.taxId));
  assert(!summary.body.includes(details.addressLine1));
  const employee = randomUUID();
  await db.prisma.membership.create({
    data: { authUserId: employee, companyId: company.id, role: "EMPLOYEE" },
  });
  for (const stranger of [employee, randomUUID()])
    assert.equal(
      (await app.inject({ method: "GET", url, headers: authHeaders(stranger) })).statusCode,
      403,
    );
  const update = {
    ...companyFields,
    displayName: "Edited registration",
    registrationDetails: { ...details, addressLine1: "Updated synthetic street" },
    expectedRevision: read.json().revision,
  };
  const patched = await app.inject({
    method: "PATCH",
    url,
    headers: authHeaders(user),
    payload: update,
  });
  assert.equal(patched.statusCode, 200, patched.body);
  assert.equal(patched.json().company.accessStatus, "PENDING");
  assert.equal(
    patched.json().registrationDetails.addressLine1,
    update.registrationDetails.addressLine1,
  );
  assert.equal(
    (await app.inject({ method: "PATCH", url, headers: authHeaders(user), payload: update }))
      .statusCode,
    409,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url,
        headers: authHeaders(employee),
        payload: { ...update, expectedRevision: patched.json().revision },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url,
        headers: authHeaders(user),
        payload: { ...update, expectedRevision: patched.json().revision, accessStatus: "APPROVED" },
      })
    ).statusCode,
    400,
  );
  const persisted = await db.prisma.company.findUniqueOrThrow({ where: { id: company.id } });
  assert.equal(persisted.contactEmail, `${user}@example.test`);
  const audit = await db.prisma.auditEvent.findFirstOrThrow({
    where: { companyId: company.id, action: "COMPANY_REGISTRATION_UPDATED" },
  });
  assert(!JSON.stringify(audit.after).includes(details.taxId));
});

test("legacy companies stay usable; registration editing cannot bypass historical timezone protection", async (t) => {
  const db = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const fixture = await companyFixture(db.prisma);
  const app = buildApp({
    env: testEnvironment,
    database: db,
    auth: fakeAuthGateway(),
    logger: false,
  });
  t.after(() => app.close());
  const url = `/onboarding/companies/${fixture.companyId}/registration`;
  const read = await app.inject({ method: "GET", url, headers: authHeaders(fixture.authUserId) });
  assert.equal(read.statusCode, 200);
  assert.equal(read.json().registrationDetails, null);
  const payload = {
    ...companyFields,
    timezone: "Europe/Lisbon",
    registrationDetails: details,
    expectedRevision: read.json().revision,
  };
  const failed = await app.inject({
    method: "PATCH",
    url,
    headers: authHeaders(fixture.authUserId),
    payload,
  });
  assert.equal(failed.statusCode, 409);
  assert.equal(failed.json().error.code, "TIMEZONE_MIGRATION_REQUIRED");
  assert.equal(
    await db.prisma.companyRegistration.count({ where: { companyId: fixture.companyId } }),
    0,
  );
  assert.equal(
    (await db.prisma.company.findUniqueOrThrow({ where: { id: fixture.companyId } })).accessStatus,
    "APPROVED",
  );
});
