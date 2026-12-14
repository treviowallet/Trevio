import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { buildApp } from "../../src/application.js";
import { createDatabase } from "../../src/plugins/database.js";
import { testEnvironment } from "../support/environment.js";

test("OpenAPI covers registered API routes, auth, headers, responses and valid examples", async (t) => {
  // Pool creation is lazy; documentation must not query PostgreSQL or Supabase.
  const app = buildApp({
    env: testEnvironment,
    logger: false,
    database: createDatabase(testEnvironment),
  });
  t.after(() => app.close());
  const routes: { method: string; url: string; body?: unknown }[] = [];
  app.addHook("onRoute", (route) => {
    if (route.url.startsWith("/docs")) return;
    for (const method of Array.isArray(route.method) ? route.method : [route.method]) {
      if (method !== "HEAD" && method !== "OPTIONS")
        routes.push({ method, url: route.url, body: route.schema?.body });
    }
  });
  const response = await app.inject("/docs/json");
  assert.equal(response.statusCode, 200);
  const document = response.json();
  assert.equal(document.openapi, "3.0.3");
  const operations = Object.entries(document.paths).flatMap(([path, item]) =>
    Object.keys(item as object).map((method) => `${method.toUpperCase()} ${path}`),
  );
  assert.deepEqual(
    operations.sort(),
    routes.map((route) => `${route.method} ${route.url.replace(/:([^/]+)/g, "{$1}")}`).sort(),
  );
  for (const operation of ["signup", "login", "refresh"]) {
    assert.ok(operations.includes(`POST /auth/${operation}`));
    assert.deepEqual(document.paths[`/auth/${operation}`].post.security, []);
    assert.ok(!document.paths[`/auth/${operation}`].post.parameters?.length);
  }
  assert.deepEqual(document.paths["/health"].get.security, []);
  assert.deepEqual(document.paths["/company"].get.security, [{ supabaseBearer: [] }]);
  assert.deepEqual(document.paths["/internal/workers/payments/run"].post.security, [
    { workerBearer: [] },
  ]);
  for (const path of ["/treasuries", "/expenses", "/topup-orders"]) {
    const headers = document.paths[path].post.parameters;
    assert.ok(
      headers.some(
        (parameter: { name: string; required?: boolean }) =>
          parameter.name === "Idempotency-Key" && parameter.required,
      ),
    );
    assert.ok(headers.some((parameter: { name: string }) => parameter.name === "X-Company-Id"));
  }
  assert.ok(
    !document.paths["/companies"].post.parameters?.some(
      (parameter: { name: string }) => parameter.name === "X-Company-Id",
    ),
  );
  assert.ok(
    document.paths["/expenses"].post.responses["422"].content["application/json"].schema.properties
      .id,
  );
  assert.equal(
    document.paths["/transactions/export"].get.responses["200"].content["text/csv"].schema.type,
    "string",
  );
  for (const path of [
    "/dashboard",
    "/transactions",
    "/transactions/{id}",
    "/transactions/export",
    "/treasuries/{id}/activity",
  ]) {
    assert.deepEqual(document.paths[path].get.security, [{ supabaseBearer: [] }]);
    assert.ok(document.paths[path].get.responses["200"]);
    assert.ok(document.paths[path].get.responses.default);
  }
  for (const route of routes) {
    const operation =
      document.paths[route.url.replace(/:([^/]+)/g, "{$1}")][route.method.toLowerCase()];
    const example = operation.requestBody?.content["application/json"]?.schema?.example;
    if (example !== undefined && route.body instanceof z.ZodType) {
      assert.ok(
        route.body.safeParse(example).success,
        `Invalid example: ${route.method} ${route.url}`,
      );
    }
  }
});

test("production OpenAPI excludes development Auth endpoints and retains all business operations", async (t) => {
  const app = buildApp({
    env: { ...testEnvironment, NODE_ENV: "production" },
    logger: false,
    database: createDatabase(testEnvironment),
  });
  t.after(() => app.close());
  const document = (await app.inject("/docs/json")).json();
  for (const route of ["signup", "login", "refresh"]) {
    assert.equal(document.paths[`/auth/${route}`], undefined);
    assert.equal(
      (await app.inject({ method: "POST", url: `/auth/${route}`, payload: {} })).statusCode,
      404,
    );
  }
  for (const route of [
    "/topup-quotes",
    "/topup-orders",
    "/sandbox/topup-orders/{id}/events",
    "/dashboard",
    "/transactions/export",
    "/internal/workers/payments/run",
  ])
    assert(document.paths[route], route);
});

test("Swagger assets are available and same-origin requests preserve auth and CORS guards", async (t) => {
  const app = buildApp({
    env: testEnvironment,
    logger: false,
    database: createDatabase(testEnvironment),
  });
  t.after(() => app.close());
  const page = await app.inject("/docs/");
  assert.equal(page.statusCode, 200);
  assert.match(page.headers["content-type"] as string, /text\/html/);
  assert.match(page.body, /swagger-ui/);
  assert.ok(
    !(page.headers["content-security-policy"] as string).includes("upgrade-insecure-requests"),
  );
  for (const path of [
    "/docs/static/swagger-initializer.js",
    "/docs/static/swagger-ui-bundle.js",
    "/docs/static/swagger-ui.css",
  ]) {
    assert.equal((await app.inject(path)).statusCode, 200, path);
  }
  const request = {
    method: "POST" as const,
    url: "/companies",
    payload: { legalName: "Trevio Dev", displayName: "Trevio", timezone: "America/Sao_Paulo" },
  };
  const sameOrigin = await app.inject({
    ...request,
    headers: { host: "localhost:3000", origin: "http://localhost:3000" },
  });
  assert.equal(sameOrigin.statusCode, 401);
  assert.equal(sameOrigin.json().error.code, "ACCESS_TOKEN_REQUIRED");
  const denied = await app.inject({
    ...request,
    headers: { host: "localhost:3000", origin: "https://other.example.com" },
  });
  assert.equal(denied.statusCode, 403);
  const preflight = await app.inject({
    method: "OPTIONS",
    url: "/treasuries",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization,content-type,x-company-id,idempotency-key",
    },
  });
  assert.equal(preflight.statusCode, 204);
  assert.match(preflight.headers["access-control-allow-headers"] as string, /Idempotency-Key/i);
});
