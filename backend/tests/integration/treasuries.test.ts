import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import {
  lockTreasury,
  requireOperationalTreasury,
} from "../../src/modules/treasuries/observations.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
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

test("Treasury creation commits wallet/secret/outbox/audit with concurrent idempotency, strict DTOs and no secrets in logs", async (t) => {
  const { database, app, logs } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const request = {
    method: "POST" as const,
    url: "/treasuries",
    payload: { name: " Operating Treasury " },
    headers: { ...authHeaders(a.authUserId), "idempotency-key": randomUUID() },
  };
  const before = await database.prisma.treasury.count({ where: { companyId: a.companyId } });
  const [one, two] = await Promise.all([app.inject(request), app.inject(request)]);
  assert.equal(one.statusCode, 201, one.body);
  assert.equal(two.statusCode, 201, two.body);
  assert.deepEqual(one.json(), two.json());
  const created = one.json();
  assert.equal(created.name, "Operating Treasury");
  assert.equal(created.status, "PROVISIONING");
  const secret = await database.prisma.treasurySigner.findUniqueOrThrow({
    where: { companyId_treasuryId: { companyId: a.companyId, treasuryId: created.id } },
  });
  assert.equal(
    await database.prisma.treasury.count({ where: { companyId: a.companyId } }),
    before + 1,
  );
  assert.equal(
    await database.prisma.outboxMessage.count({
      where: {
        companyId: a.companyId,
        kind: "TREASURY_PROVISIONING",
        deduplicationKey: created.id,
      },
    }),
    1,
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { companyId: a.companyId, entityId: created.id, action: "TREASURY_CREATED" },
    }),
    1,
  );
  const other = await app.inject({
    ...request,
    payload: { name: "Second Treasury" },
    headers: { ...request.headers, "idempotency-key": randomUUID() },
  });
  assert.equal(other.statusCode, 201, other.body);
  assert.notEqual(created.walletAddress, other.json().walletAddress);
  const conflict = await app.inject({ ...request, payload: { name: "Different" } });
  assert.equal(conflict.statusCode, 409);
  const missingKey = await app.inject({ ...request, headers: authHeaders(a.authUserId) });
  assert.equal(missingKey.statusCode, 400);
  // Client-supplied signer material is rejected and never echoed/logged.
  const forged = await app.inject({
    ...request,
    payload: { name: "Forged", privateKey: "private-key-sentinel" },
  });
  assert.equal(forged.statusCode, 400);
  const list = await app.inject({ url: "/treasuries", headers: authHeaders(a.authUserId) });
  const detail = await app.inject({
    url: `/treasuries/${created.id}`,
    headers: authHeaders(a.authUserId),
  });
  assert.equal(detail.statusCode, 200);
  assert.equal(list.json().items.length, before + 2);
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const pageUrl: string = `/treasuries?limit=1${cursor ? `&cursor=${cursor}` : ""}`;
    const page = await app.inject({
      url: pageUrl,
      headers: authHeaders(a.authUserId),
    });
    for (const item of page.json().items) {
      assert(!seen.has(item.id), "pagination repeated a Treasury");
      seen.add(item.id);
    }
    cursor = page.json().nextCursor;
  } while (cursor);
  assert.equal(seen.size, before + 2);
  const audit = await database.prisma.auditEvent.findMany({
    where: { companyId: a.companyId, entityId: created.id },
  });
  const publicOutput =
    one.body +
    two.body +
    other.body +
    list.body +
    detail.body +
    forged.body +
    logs.join("") +
    JSON.stringify(audit);
  for (const sentinel of [
    testEnvironment.TREASURY_KEY_ENCRYPTION_KEY,
    secret.reference,
    JSON.stringify(secret.encryptedEnvelope),
    "private-key-sentinel",
    "encryptedEnvelope",
    "signerReference",
  ])
    assert(!publicOutput.includes(sentinel));
});

test("Treasury administration preserves historical identity, denies nonoperational use and cannot manually activate", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const headers = authHeaders(a.authUserId);
  const original = a.treasury;
  const renamed = await app.inject({
    method: "PATCH",
    url: `/treasuries/${original.id}`,
    headers,
    payload: { name: "Renamed" },
  });
  assert.equal(renamed.statusCode, 200, renamed.body);
  assert.equal(renamed.json().walletAddress, original.walletAddress);
  assert.equal(
    (await database.prisma.expense.findUniqueOrThrow({ where: { id: a.expense.id } })).treasuryId,
    original.id,
  );
  const activate = await app.inject({
    method: "PATCH",
    url: `/treasuries/${original.id}`,
    headers,
    payload: { status: "ACTIVE" },
  });
  assert.equal(activate.statusCode, 200);
  assert.equal(activate.json().status, "PROVISIONING");
  await assert.rejects(
    database.prisma.$transaction(async (tx) =>
      requireOperationalTreasury(
        await lockTreasury(tx, { companyId: a.companyId, treasuryId: original.id }),
      ),
    ),
    { code: "TREASURY_NOT_OPERATIONAL" },
  );
  const changeWallet = await app.inject({
    method: "PATCH",
    url: `/treasuries/${original.id}`,
    headers,
    payload: { walletAddress: "foreign" },
  });
  assert.equal(changeWallet.statusCode, 400);
  await assertIsolation(app, {
    userId: a.authUserId,
    ownCompanyId: a.companyId,
    otherCompanyId: b.companyId,
    requests: [
      { method: "GET", url: "/treasuries" },
      { method: "GET", url: `/treasuries/${b.treasury.id}`, foreignResource: true },
      {
        method: "PATCH",
        url: `/treasuries/${b.treasury.id}`,
        payload: { name: "Forbidden" },
        foreignResource: true,
      },
    ],
  });
  assert.equal(
    (await database.prisma.treasury.findUniqueOrThrow({ where: { id: b.treasury.id } })).name,
    b.treasury.name,
  );
  // Cursor is scoped; it cannot leak the existence/order of another company's Treasury.
  const cursor = await app.inject({ url: `/treasuries?cursor=${b.treasury.id}`, headers });
  assert.equal(cursor.statusCode, 404);
  const page = await app.inject({ url: "/treasuries?limit=1", headers });
  assert.equal(page.json().items.length, 1);
  await database.prisma.membership.update({
    where: { companyId_authUserId: { companyId: a.companyId, authUserId: a.authUserId } },
    data: { role: "EMPLOYEE" },
  });
  assert.equal((await app.inject({ url: "/treasuries", headers })).statusCode, 403);
  // No physical removal endpoint; historical references remain intact.
  assert.equal(
    (await app.inject({ method: "DELETE", url: `/treasuries/${original.id}`, headers })).statusCode,
    404,
  );
});
