import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import type { CurrentUser } from "../../src/gateways/supabase-auth.js";
import { runInvitationDelivery } from "../../src/modules/invitations/delivery.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { pendingInvitationToken } from "../support/invitations.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";

function setup() {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const users = new Map<string, Omit<CurrentUser, "userId">>();
  const base = fakeAuthGateway();
  let currentUserReads = 0;
  const app = buildApp({
    env: testEnvironment,
    database,
    logger: false,
    auth: {
      ...base,
      async currentUser(token) {
        currentUserReads++;
        return {
          userId: token,
          ...(users.get(token) ?? { email: "unknown@example.test", emailVerified: true }),
        };
      },
    },
  });
  return { database, app, users, userReads: () => currentUserReads };
}

test("invite acceptance checks current verified email, allows no previous membership and concurrent retries create one stable EMPLOYEE binding", async (t) => {
  const { database, app, users, userReads } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const invite = await app.inject({
    method: "POST",
    url: `/employees/${a.employee.id}/invitations`,
    headers: authHeaders(a.authUserId),
  });
  assert.equal(invite.statusCode, 201, invite.body);
  const pending = await pendingInvitationToken(database.prisma, a.companyId, a.employee.id);
  assert(!invite.body.includes(pending.token));
  const user = randomUUID();
  const request = {
    method: "POST" as const,
    url: "/invitations/accept",
    headers: authHeaders(user),
    payload: { token: pending.token },
  };
  assert.equal((await app.inject({ ...request, headers: {} })).statusCode, 401);
  users.set(user, { email: "different@example.test", emailVerified: true });
  assert.equal((await app.inject(request)).json().error.code, "INVITATION_EMAIL_MISMATCH");
  assert.equal(
    await database.prisma.membership.count({ where: { companyId: a.companyId, authUserId: user } }),
    0,
  );
  users.set(user, { email: a.employee.email, emailVerified: false });
  assert.equal((await app.inject(request)).json().error.code, "VERIFIED_EMAIL_REQUIRED");
  users.set(user, { email: a.employee.email, emailVerified: true });
  const [one, two] = await Promise.all([app.inject(request), app.inject(request)]);
  assert.equal(one.statusCode, 200, one.body);
  assert.equal(two.statusCode, 200, two.body);
  assert.deepEqual(one.json(), two.json());
  assert.equal(one.json().employeeId, a.employee.id);
  assert.equal(one.json().companyId, a.companyId);
  assert.equal(userReads(), 4);
  assert.equal(
    await database.prisma.membership.count({ where: { companyId: a.companyId, authUserId: user } }),
    1,
  );
  assert.equal(
    (
      await database.prisma.membership.findUniqueOrThrow({
        where: { companyId_authUserId: { companyId: a.companyId, authUserId: user } },
      })
    ).role,
    "EMPLOYEE",
  );
  assert.equal(
    (await database.prisma.employee.findUniqueOrThrow({ where: { id: a.employee.id } })).authUserId,
    user,
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: {
        companyId: a.companyId,
        entityId: pending.invitation.id,
        action: "INVITATION_ACCEPTED",
      },
    }),
    1,
  );
  const outbox = await database.prisma.outboxMessage.findUniqueOrThrow({
    where: { id: pending.outbox.id },
  });
  assert.equal(outbox.status, "DONE");
  assert(!JSON.stringify(outbox.payload).includes("encryptedEnvelope"));
  const another = randomUUID();
  users.set(another, { email: a.employee.email, emailVerified: true });
  assert.equal(
    (await app.inject({ ...request, headers: authHeaders(another) })).json().error.code,
    "INVITATION_ALREADY_ACCEPTED",
  );
  // Replaying an accepted token after membership revocation cannot re-grant access.
  await database.prisma.membership.update({
    where: { companyId_authUserId: { companyId: a.companyId, authUserId: user } },
    data: { status: "INACTIVE" },
  });
  assert.deepEqual((await app.inject(request)).json(), one.json());
  assert.equal((await app.inject({ url: "/company", headers: authHeaders(user) })).statusCode, 403);
});

test("reinvitation revokes old token/outbox; expiry and inactive employee never grant membership; accepted email cannot silently rebind", async (t) => {
  const { database, app, users } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const headers = authHeaders(a.authUserId);
  const reinvite = () =>
    app.inject({ method: "POST", url: `/employees/${a.employee.id}/invitations`, headers });
  await reinvite();
  const old = await pendingInvitationToken(database.prisma, a.companyId, a.employee.id);
  await reinvite();
  const current = await pendingInvitationToken(database.prisma, a.companyId, a.employee.id);
  assert.notEqual(current.invitation.id, old.invitation.id);
  assert.equal(
    (await database.prisma.invitation.findUniqueOrThrow({ where: { id: old.invitation.id } }))
      .status,
    "REVOKED",
  );
  assert(
    !JSON.stringify(
      (await database.prisma.outboxMessage.findUniqueOrThrow({ where: { id: old.outbox.id } }))
        .payload,
    ).includes("encryptedEnvelope"),
  );
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { companyId: a.companyId, entityId: old.invitation.id, action: "INVITATION_REVOKED" },
    }),
    1,
  );
  const user = randomUUID();
  users.set(user, { email: a.employee.email, emailVerified: true });
  const accept = (token: string) =>
    app.inject({
      method: "POST",
      url: "/invitations/accept",
      headers: authHeaders(user),
      payload: { token },
    });
  assert.equal((await accept(old.token)).json().error.code, "INVITATION_INACTIVE");
  await database.prisma.invitation.update({
    where: { id: current.invitation.id },
    data: { expiresAt: new Date(Date.now() - 1) },
  });
  assert.equal((await accept(current.token)).statusCode, 410);
  await reinvite();
  const latest = await pendingInvitationToken(database.prisma, a.companyId, a.employee.id);
  await app.inject({
    method: "PATCH",
    url: `/employees/${a.employee.id}`,
    headers,
    payload: { status: "INACTIVE" },
  });
  assert.equal((await accept(latest.token)).json().error.code, "INVITATION_INACTIVE");
  assert.equal(
    await database.prisma.membership.count({ where: { companyId: a.companyId, authUserId: user } }),
    0,
  );
  await reinvite();
  const reenabled = await pendingInvitationToken(database.prisma, a.companyId, a.employee.id);
  assert.equal((await accept(reenabled.token)).statusCode, 200);
  const emailChange = await app.inject({
    method: "PATCH",
    url: `/employees/${a.employee.id}`,
    headers,
    payload: { email: "new@example.test" },
  });
  assert.equal(emailChange.json().error.code, "EMPLOYEE_EMAIL_REBIND_REQUIRED");
  assert.equal((await reinvite()).json().error.code, "EMPLOYEE_ALREADY_BOUND");
});

test("SMTP delivery failure leaves committed employee and the same encrypted invitation retryable; success clears secret and old lease cannot publish", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  const create = await app.inject({
    method: "POST",
    url: "/employees",
    headers: authHeaders(a.authUserId),
    payload: {
      name: "Delivery",
      email: "delivery@example.test",
      treasuryId: a.treasury.id,
      policyId: a.policy.id,
    },
  });
  assert.equal(create.statusCode, 201, create.body);
  const employeeId = create.json().id;
  const pending = await pendingInvitationToken(database.prisma, a.companyId, employeeId);
  const claim = async () => {
    const leaseToken = randomUUID();
    await database.prisma
      .$executeRaw`UPDATE trevio.outbox_messages SET status='RUNNING', lease_token=${leaseToken}::uuid, lease_until=clock_timestamp()+interval '60 seconds' WHERE id=${pending.outbox.id}::uuid`;
    return { companyId: a.companyId, outboxId: pending.outbox.id, leaseToken };
  };
  let deliveries = 0;
  const mailer = {
    async send(mail: { invitationId: string; token: string }) {
      deliveries++;
      assert.equal(mail.invitationId, pending.invitation.id);
      assert.equal(mail.token, pending.token);
      // Independent connection proves cadastro committed before any send.
      assert.equal(
        await database.prisma.employee.count({ where: { companyId: a.companyId, id: employeeId } }),
        1,
      );
      if (deliveries === 1) throw new Error(`smtp-secret-${pending.token}`);
    },
  };
  const oldLease = await claim();
  assert.equal(
    (
      await runInvitationDelivery(
        database.prisma,
        testEnvironment,
        mailer,
        oldLease,
        new AbortController().signal,
      )
    ).status,
    "WAITING",
  );
  assert.equal(
    (await database.prisma.employee.findUniqueOrThrow({ where: { id: employeeId } })).status,
    "INVITED",
  );
  const waiting = await database.prisma.outboxMessage.findUniqueOrThrow({
    where: { id: pending.outbox.id },
  });
  assert.equal(waiting.lastError, "INVITATION_DELIVERY_PENDING");
  assert(!JSON.stringify(waiting.payload).includes(pending.token));
  assert.equal(
    (
      await runInvitationDelivery(
        database.prisma,
        testEnvironment,
        mailer,
        oldLease,
        new AbortController().signal,
      )
    ).status,
    "FENCED",
  );
  assert.equal(deliveries, 1);
  assert.equal(
    (
      await runInvitationDelivery(
        database.prisma,
        testEnvironment,
        mailer,
        await claim(),
        new AbortController().signal,
      )
    ).status,
    "DONE",
  );
  assert.equal(deliveries, 2);
  assert.equal(
    await database.prisma.invitation.count({ where: { companyId: a.companyId, employeeId } }),
    1,
  );
  const done = await database.prisma.outboxMessage.findUniqueOrThrow({
    where: { id: pending.outbox.id },
  });
  assert(!JSON.stringify(done.payload).includes("encryptedEnvelope"));
});

test("distinct identities racing one invitation create exactly one employee membership; accepting an existing ADMIN invite preserves its prior role", async (t) => {
  const { database, app, users } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  await app.inject({
    method: "POST",
    url: `/employees/${a.employee.id}/invitations`,
    headers: authHeaders(a.authUserId),
  });
  const pending = await pendingInvitationToken(database.prisma, a.companyId, a.employee.id);
  const identities = [randomUUID(), randomUUID()];
  for (const id of identities) users.set(id, { email: a.employee.email, emailVerified: true });
  const responses = await Promise.all(
    identities.map((id) =>
      app.inject({
        method: "POST",
        url: "/invitations/accept",
        headers: authHeaders(id),
        payload: { token: pending.token },
      }),
    ),
  );
  assert.deepEqual(responses.map((response) => response.statusCode).sort(), [200, 409]);
  assert.equal(
    await database.prisma.membership.count({
      where: { companyId: a.companyId, authUserId: { in: identities } },
    }),
    1,
  );
  const b = await companyFixture(database.prisma);
  await app.inject({
    method: "POST",
    url: `/employees/${b.employee.id}/invitations`,
    headers: authHeaders(b.authUserId),
  });
  const adminInvite = await pendingInvitationToken(database.prisma, b.companyId, b.employee.id);
  users.set(b.authUserId, { email: b.employee.email, emailVerified: true });
  const accepted = await app.inject({
    method: "POST",
    url: "/invitations/accept",
    headers: authHeaders(b.authUserId),
    payload: { token: adminInvite.token },
  });
  assert.equal(accepted.statusCode, 200, accepted.body);
  assert.equal(
    (await database.prisma.membership.findUniqueOrThrow({ where: { id: b.membership.id } })).role,
    "ADMIN",
  );
  assert.equal(await database.prisma.membership.count({ where: { companyId: b.companyId } }), 1);
});

test("an invitation sender that loses its lease during delivery cannot clear the current owner's envelope or publish DONE", async (t) => {
  const { database, app } = setup();
  t.after(() => app.close());
  const a = await companyFixture(database.prisma);
  await app.inject({
    method: "POST",
    url: `/employees/${a.employee.id}/invitations`,
    headers: authHeaders(a.authUserId),
  });
  const pending = await pendingInvitationToken(database.prisma, a.companyId, a.employee.id);
  const oldToken = randomUUID();
  const newToken = randomUUID();
  await database.prisma
    .$executeRaw`UPDATE trevio.outbox_messages SET status='RUNNING', lease_token=${oldToken}::uuid, lease_until=clock_timestamp()+interval '60 seconds' WHERE id=${pending.outbox.id}::uuid`;
  const result = await runInvitationDelivery(
    database.prisma,
    testEnvironment,
    {
      async send() {
        await database.prisma.outboxMessage.update({
          where: { id: pending.outbox.id },
          data: { leaseToken: newToken },
        });
      },
    },
    { companyId: a.companyId, outboxId: pending.outbox.id, leaseToken: oldToken },
    new AbortController().signal,
  );
  assert.equal(result.status, "FENCED");
  const current = await database.prisma.outboxMessage.findUniqueOrThrow({
    where: { id: pending.outbox.id },
  });
  assert.equal(current.status, "RUNNING");
  assert.equal(current.leaseToken, newToken);
  assert.deepEqual(current.payload, pending.outbox.payload);
});
