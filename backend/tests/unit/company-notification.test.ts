import assert from "node:assert/strict";
import { test } from "node:test";
import { companyNotificationMail } from "../../src/modules/companies/delivery.js";

test("admission templates describe each event and use a fixed authenticated product URL", () => {
  for (const event of ["RECEIVED", "APPROVED", "REJECTED", "SUSPENDED", "REACTIVATED"] as const) {
    const message = companyNotificationMail("public-id", "https://www.trevio.site", {
      event,
      email: "admin@example.test",
      companyName: "Company",
      occurredAt: "2026-11-01T12:00:00.000Z",
    });
    assert.ok(message.text.includes("https://www.trevio.site/app"));
    assert.ok(message.text.includes("2026-11-01T12:00:00.000Z"));
    assert.ok(message.text.includes("não concede acesso"));
    assert.equal(new URL(message.text.match(/https:\/\/\S+/)![0]).search, "");
    assert.ok(!message.text.includes("Supabase"));
  }
});
