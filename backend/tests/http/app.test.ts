import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { buildApp } from "../../src/application.js";
import { testEnvironment } from "../support/environment.js";

test("factory does not listen; health is public and shutdown closes injected resources", async () => {
  let closed = false;
  const app = buildApp({
    env: testEnvironment,
    logger: false,
    close: async () => {
      closed = true;
    },
  });
  assert.equal(app.server.listening, false);
  const response = await app.inject("/health");
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: "ok" });
  assert.match(response.headers["x-request-id"] as string, /^[a-f0-9-]{36}$/);
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  await app.close();
  assert.equal(closed, true);
});

test("CORS accepts configured origin and rejects another origin", async (t) => {
  const app = buildApp({ env: testEnvironment, logger: false });
  t.after(() => app.close());
  const allowed = await app.inject({
    url: "/health",
    headers: { origin: testEnvironment.FRONTEND_URL },
  });
  assert.equal(allowed.headers["access-control-allow-origin"], testEnvironment.FRONTEND_URL);
  const denied = await app.inject({
    url: "/health",
    headers: { origin: "https://other.example.com" },
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.json().error.code, "ORIGIN_NOT_ALLOWED");
  assert.equal(denied.headers["access-control-allow-origin"], undefined);
});

test("CORS preflight carries the explicit PATCH/DELETE methods and private API headers", async (t) => {
  const app = buildApp({ env: testEnvironment, logger: false });
  t.after(() => app.close());
  for (const method of ["PATCH", "DELETE"]) {
    const result = await app.inject({
      method: "OPTIONS",
      url: "/me/account",
      headers: {
        origin: testEnvironment.FRONTEND_URL,
        "access-control-request-method": method,
        "access-control-request-headers": "authorization,content-type",
      },
    });
    assert.equal(result.statusCode, 204);
    assert.ok(String(result.headers["access-control-allow-methods"]).includes(method));
    assert.match(String(result.headers["access-control-allow-headers"]), /Authorization/);
    assert.match(String(result.headers["access-control-expose-headers"]), /X-Request-Id/);
    assert.equal(result.headers["access-control-allow-credentials"], undefined);
  }
});

test("payload validation and internal errors have sanitized correlated envelopes", async (t) => {
  const app = buildApp({ env: testEnvironment, logger: false });
  t.after(() => app.close());
  app.post(
    "/test-validation",
    {
      schema: {
        body: z.object({ name: z.string().min(1) }),
        response: { 200: z.object({ name: z.string() }) },
      },
    },
    async (request) => request.body,
  );
  app.get("/test-failure", async () => {
    throw new Error("postgresql://private-secret:password@host/database");
  });
  app.get("/test-bigint", async () => ({ unsafe: 1n }));
  const bad = await app.inject({ method: "POST", url: "/test-validation", payload: { name: "" } });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.json().error.code, "VALIDATION_ERROR");
  const valid = await app.inject({
    method: "POST",
    url: "/test-validation",
    payload: { name: "Trevio" },
  });
  assert.deepEqual(valid.json(), { name: "Trevio" });
  for (const url of ["/test-failure", "/test-bigint"]) {
    const result = await app.inject(url);
    assert.equal(result.statusCode, 500);
    assert.equal(result.json().error.code, "INTERNAL_ERROR");
    assert.equal(result.json().error.requestId, result.headers["x-request-id"]);
    assert.ok(!result.body.includes("private-secret"));
  }
  const missing = await app.inject("/not-found?token=private-secret");
  assert.equal(missing.statusCode, 404);
  assert.ok(!missing.body.includes("private-secret"));
});

test("request and error logs exclude bearer tokens, query secrets and raw SDK messages", async (t) => {
  const lines: string[] = [];
  const app = buildApp({
    env: testEnvironment,
    logger: {
      level: "info",
      stream: {
        write: (line) => {
          lines.push(line);
        },
      },
    },
  });
  t.after(() => app.close());
  app.get("/failing", async () => {
    throw new Error("database-password-sentinel");
  });
  await app.inject({
    url: "/failing?token=query-token-sentinel",
    headers: { authorization: "Bearer bearer-token-sentinel" },
  });
  const output = lines.join("");
  for (const sentinel of [
    "database-password-sentinel",
    "query-token-sentinel",
    "bearer-token-sentinel",
  ]) {
    assert.ok(!output.includes(sentinel));
  }
  assert.ok(output.includes("Request failed"));
});
