import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";
import { fakeAuthGateway, authHeaders } from "../support/auth.js";
import { randomUUID } from "node:crypto";
import { processSandboxEvent } from "../../src/modules/topups/events.js";
import { pixSandboxGateway } from "../../src/gateways/pix-sandbox.js";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import type { Transaction } from "../../src/plugins/database.js";
import type { Environment } from "../../src/config/env.js";

test("sandbox quotes use exact server fees/rate/expiry, reject unauthorized or inactive destinations and create no funds", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma),
    b = await companyFixture(database.prisma);
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "ACTIVE" },
  });
  const headers = authHeaders(a.authUserId);
  const request = (payload: unknown, requestHeaders = headers) =>
    app.inject({
      method: "POST",
      url: "/topup-quotes",
      headers: requestHeaders,
      payload: payload as object,
    });
  const before = Date.now();
  const result = await request({ treasuryId: a.treasury.id, fiatAmount: "5000.00" });
  assert.equal(result.statusCode, 201, result.body);
  const quote = result.json();
  assert.equal(quote.mode, "SANDBOX");
  assert.equal(quote.fiatCurrency, "BRL");
  assert.equal(quote.networkFee, "9.90");
  assert.equal(quote.serviceFee, "20.00");
  assert.equal(quote.exchangeRate, "5.08");
  assert.equal(quote.usdcAmount, "978.366141");
  assert.ok(Date.parse(quote.expiresAt) >= before + 295000);
  assert.ok(Date.parse(quote.expiresAt) <= Date.now() + 305000);
  for (const payload of [
    { treasuryId: a.treasury.id, fiatAmount: "5000.001" },
    { treasuryId: a.treasury.id, fiatAmount: "5000.00", exchangeRate: "1" },
    { treasuryId: a.treasury.id, fiatAmount: "5000.00", destinationWalletAddress: "external" },
  ])
    assert.equal((await request(payload)).statusCode, 400);
  assert.equal((await request({ treasuryId: a.treasury.id, fiatAmount: "29.90" })).statusCode, 422);
  assert.equal(
    (await request({ treasuryId: b.treasury.id, fiatAmount: "5000.00" })).statusCode,
    404,
  );
  assert.equal(
    (await request({ treasuryId: a.treasury.id, fiatAmount: "5000.00" }, {})).statusCode,
    401,
  );
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "EMPLOYEE" },
  });
  assert.equal(
    (await request({ treasuryId: a.treasury.id, fiatAmount: "5000.00" })).statusCode,
    403,
  );
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "ADMIN" },
  });
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "INACTIVE" },
  });
  assert.equal(
    (await request({ treasuryId: a.treasury.id, fiatAmount: "5000.00" })).statusCode,
    409,
  );
  assert.equal(await database.prisma.topUpQuote.count({ where: { companyId: a.companyId } }), 2); // fixture + created quote
  assert.equal(
    await database.prisma.treasuryBalanceObservation.count({ where: { companyId: a.companyId } }),
    0,
  );
  assert.equal(await database.prisma.paymentJob.count({ where: { companyId: a.companyId } }), 0);
});

test("ADMIN sandbox events commit payment/history/job once; altered, late, unauthorized events never deliver and injected failure rolls back", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma),
    b = await companyFixture(database.prisma);
  const headers = authHeaders(a.authUserId),
    eventId = randomUUID();
  const event = (id = a.order.id, amount = "5000.00", event = eventId, requestHeaders = headers) =>
    app.inject({
      method: "POST",
      url: `/sandbox/topup-orders/${id}/events`,
      headers: requestHeaders,
      payload: { eventId: event, type: "PAYMENT_CONFIRMED", fiatAmount: amount },
    });
  assert.equal((await event(a.order.id, "5000.00", eventId, {})).statusCode, 401);
  assert.equal((await event(b.order.id)).statusCode, 404);
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "EMPLOYEE" },
  });
  assert.equal((await event()).statusCode, 403);
  await database.prisma.membership.update({
    where: { id: a.membership.id },
    data: { role: "ADMIN" },
  });
  const pair = await Promise.all([event(), event()]);
  assert.deepEqual(
    pair.map((r) => r.statusCode),
    [200, 200],
  );
  assert.ok(pair.every((r) => r.json().status === "PROCESSED"));
  assert.ok(!pair[0].body.includes(testEnvironment.PIX_SANDBOX_EVENT_SECRET));
  assert.equal((await event(a.order.id, "5001.00")).statusCode, 409);
  assert.equal((await event(a.order.id, "5000.00", randomUUID())).statusCode, 200);
  assert.equal(await database.prisma.paymentJob.count({ where: { topUpOrderId: a.order.id } }), 1);
  assert.equal(
    await database.prisma.auditEvent.count({
      where: { entityId: a.order.id, action: "TOPUP_PAYMENT_CONFIRMED" },
    }),
    1,
  );
  const paid = await database.prisma.topUpOrder.findUniqueOrThrow({ where: { id: a.order.id } });
  assert.ok(paid.paidAt);
  assert.equal(paid.status, "PAYMENT_CONFIRMED");

  const c = await companyFixture(database.prisma);
  await database.prisma.topUpOrder.update({
    where: { id: c.order.id },
    data: { paymentExpiresAt: new Date(0) },
  });
  const late = await event(c.order.id, "5000.00", randomUUID(), authHeaders(c.authUserId));
  assert.equal(late.json().status, "REQUIRES_RECONCILIATION");
  assert.equal(await database.prisma.paymentJob.count({ where: { topUpOrderId: c.order.id } }), 0);
  assert.equal(
    (await database.prisma.topUpOrder.findUniqueOrThrow({ where: { id: c.order.id } })).paidAt,
    null,
  );

  const d = await companyFixture(database.prisma);
  const scope = {
    companyId: d.companyId,
    membershipId: d.membership.id,
    actorUserId: d.authUserId,
    role: "ADMIN" as const,
  };
  const envelope = pixSandboxGateway(testEnvironment).envelope({
    origin: "trevio-pix-sandbox",
    mode: "SANDBOX",
    type: "PAYMENT_CONFIRMED",
    eventId: randomUUID(),
    companyId: d.companyId,
    orderId: d.order.id,
    providerReference: d.order.providerReference,
    currency: "BRL",
    fiatAmountCents: "500000",
  });
  const broken = new Proxy(database.prisma, {
    get(target, property) {
      if (property === "$transaction")
        return (work: (tx: Transaction) => Promise<unknown>) =>
          target.$transaction((tx) =>
            work(
              new Proxy(tx, {
                get(transaction, key) {
                  if (key === "paymentJob")
                    return new Proxy(transaction.paymentJob, {
                      get(delegate, method) {
                        if (method === "create")
                          return () => {
                            throw new Error("Injected job failure");
                          };
                        return Reflect.get(delegate, method);
                      },
                    });
                  return Reflect.get(transaction, key);
                },
              }),
            ),
          );
      return Reflect.get(target, property);
    },
  }) as PrismaClient;
  await assert.rejects(processSandboxEvent(broken, testEnvironment, scope, envelope));
  assert.equal(
    await database.prisma.sandboxEvent.count({ where: { topUpOrderId: d.order.id } }),
    0,
  );
  assert.equal(
    (await database.prisma.topUpOrder.findUniqueOrThrow({ where: { id: d.order.id } })).paidAt,
    null,
  );
  assert.equal(await database.prisma.auditEvent.count({ where: { entityId: d.order.id } }), 0);
  const disabled = buildApp({
    env: { ...testEnvironment, PIX_MODE: "disabled" } as unknown as Environment,
    database: createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() }),
    auth: fakeAuthGateway(),
    logger: false,
  });
  t.after(() => disabled.close());
  assert.equal(
    (
      await disabled.inject({
        method: "POST",
        url: `/sandbox/topup-orders/${a.order.id}/events`,
        headers,
        payload: { eventId, type: "PAYMENT_CONFIRMED", fiatAmount: "5000.00" },
      })
    ).statusCode,
    404,
  );
});

test("orders lock the quote, enforce idempotency and server expiry, and never expose a real Pix", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  const app = buildApp({ env: testEnvironment, database, auth: fakeAuthGateway(), logger: false });
  t.after(() => app.close());
  const a = await companyFixture(database.prisma),
    b = await companyFixture(database.prisma);
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { status: "ACTIVE" },
  });
  const headers = authHeaders(a.authUserId);
  const quote = async () =>
    (
      await app.inject({
        method: "POST",
        url: "/topup-quotes",
        headers,
        payload: { treasuryId: a.treasury.id, fiatAmount: "30.00" },
      })
    ).json();
  const order = (quoteId: string, key: string | undefined = randomUUID()) =>
    app.inject({
      method: "POST",
      url: "/topup-orders",
      headers: { ...headers, ...(key ? { "idempotency-key": key } : {}) },
      payload: { quoteId },
    });
  const q = await quote(),
    key = randomUUID();
  const pair = await Promise.all([order(q.id, key), order(q.id, key)]);
  assert.deepEqual(
    pair.map((r) => r.statusCode),
    [201, 201],
  );
  assert.equal(pair[0].json().id, pair[1].json().id);
  assert.match(pair[0].json().pixPayload, /^SANDBOX_ONLY\|NOT_A_REAL_PIX\|/);
  assert.equal(pair[0].json().paidAt, null);
  assert.equal((await order(q.id, "")).statusCode, 400);
  assert.equal((await order(b.quote.id)).statusCode, 404);
  const other = await quote();
  assert.equal((await order(other.id, key)).statusCode, 409);
  const race = await Promise.all([order(other.id), order(other.id)]);
  assert.deepEqual(race.map((r) => r.statusCode).sort(), [201, 409]);
  const expired = await quote();
  await database.prisma.topUpQuote.update({
    where: { id: expired.id },
    data: { expiresAt: new Date(0) },
  });
  assert.equal((await order(expired.id)).statusCode, 409);
  await database.prisma.topUpQuote.update({
    where: { id: q.id },
    data: { expiresAt: new Date(0) },
  });
  assert.equal((await order(q.id, key)).json().id, pair[0].json().id);
  assert.equal(await database.prisma.topUpOrder.count({ where: { companyId: a.companyId } }), 3);
  assert.equal(await database.prisma.paymentJob.count({ where: { companyId: a.companyId } }), 0);
});
