import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { buildApp } from "../../src/application.js";
import { formatUsdc, parseUsdc, usdcAmountSchema } from "../../src/utils/money.js";
import { testEnvironment } from "../support/environment.js";

test("financial transport accepts atomic precision and returns strings with structured errors", async (t) => {
  const app = buildApp({ env: testEnvironment, logger: false });
  t.after(() => app.close());
  app.post(
    "/test-money",
    {
      schema: {
        body: z.object({ amount: usdcAmountSchema, currency: z.literal("USDC") }).strict(),
        response: { 200: z.object({ amount: usdcAmountSchema, currency: z.literal("USDC") }) },
      },
    },
    async (request) => {
      const body = request.body as { amount: string };
      return { amount: formatUsdc(parseUsdc(body.amount)), currency: "USDC" as const };
    },
  );
  for (const amount of ["0.000001", "1", "9223372036854.775807"]) {
    const result = await app.inject({
      method: "POST",
      url: "/test-money",
      payload: { amount, currency: "USDC" },
    });
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().amount, formatUsdc(parseUsdc(amount)));
    assert.equal(typeof result.json().amount, "string");
  }
  for (const amount of [1.2, "1e2", "-1", "0", "0.0000001", "9223372036854.775808"]) {
    const result = await app.inject({
      method: "POST",
      url: "/test-money",
      payload: { amount, currency: "USDC" },
    });
    assert.equal(result.statusCode, 400);
    assert.equal(result.json().error.code, "VALIDATION_ERROR");
    assert.equal(result.json().error.requestId, result.headers["x-request-id"]);
  }
});
