import assert from "node:assert/strict";
import { test } from "node:test";
import { pixSandboxGateway } from "../../src/gateways/pix-sandbox.js";
import { testEnvironment } from "../support/environment.js";
import type { Environment } from "../../src/config/env.js";

test("sandbox envelopes authenticate origin, amount and scope; another secret or disabled mode cannot confirm", () => {
  const gateway = pixSandboxGateway(testEnvironment);
  const envelope = gateway.envelope({
    origin: "trevio-pix-sandbox",
    mode: "SANDBOX",
    type: "PAYMENT_CONFIRMED",
    eventId: "test",
    companyId: "11111111-1111-4111-8111-111111111111",
    orderId: "22222222-2222-4222-8222-222222222222",
    providerReference: "SANDBOX-test",
    currency: "BRL",
    fiatAmountCents: "500000",
  });
  assert.equal(gateway.verify(envelope).fiatAmountCents, "500000");
  assert.throws(() =>
    gateway.verify({ ...envelope, payload: { ...envelope.payload, fiatAmountCents: "1" } }),
  );
  assert.throws(() =>
    gateway.verify({ ...envelope, payload: { ...envelope.payload, origin: "external" } }),
  );
  assert.throws(() => gateway.verify({ ...envelope, signature: "00" }));
  assert.throws(() =>
    pixSandboxGateway({
      ...testEnvironment,
      PIX_SANDBOX_EVENT_SECRET: "another-server-secret-at-least-32-characters",
    }).verify(envelope),
  );
  assert.throws(() =>
    pixSandboxGateway({
      ...testEnvironment,
      PIX_MODE: "disabled",
    } as unknown as Environment).verify(envelope),
  );
});
