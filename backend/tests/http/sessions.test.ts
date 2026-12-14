import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { ApiError } from "../../src/plugins/errors.js";
import { testEnvironment } from "../support/environment.js";
import { fakeSessions, sessionFixture } from "../support/sessions.js";

test("public signup/login/refresh do not require bearer, company selection or database", async (t) => {
  const fixture = sessionFixture();
  const sessions = fakeSessions(fixture);
  const app = buildApp({ env: testEnvironment, logger: false, sessions });
  t.after(() => app.close());
  const credentials = { email: "user@example.test", password: "password-sentinel" };
  const signup = await app.inject({ method: "POST", url: "/auth/signup", payload: credentials });
  assert.equal(signup.statusCode, 200);
  assert.deepEqual(signup.json(), {
    user: fixture.user,
    session: null,
    requiresEmailConfirmation: true,
  });
  for (const [url, payload] of [
    ["/auth/login", credentials],
    ["/auth/refresh", { refresh_token: fixture.session.refresh_token }],
  ] as const) {
    const result = await app.inject({
      method: "POST",
      url,
      payload,
      headers: { "X-Company-Id": "ignored-public-header", authorization: "Bearer expired-token" },
    });
    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.json(), fixture);
    assert.equal(result.headers["cache-control"], "no-store");
  }
  assert.equal(signup.headers["cache-control"], "no-store");
  assert.equal(app.server.listening, false);
});

test("strict schemas reject metadata, roles, redirects and invalid credentials before provider calls", async (t) => {
  let calls = 0;
  const sessions = fakeSessions();
  sessions.signup = async () => {
    calls++;
    throw new Error("Unexpected provider call");
  };
  sessions.login = async () => {
    calls++;
    throw new Error("Unexpected provider call");
  };
  sessions.refresh = async () => {
    calls++;
    throw new Error("Unexpected provider call");
  };
  const app = buildApp({
    env: { ...testEnvironment, AUTH_RATE_LIMIT_MAX: 100 },
    logger: false,
    sessions,
  });
  t.after(() => app.close());
  const base = { email: "user@example.test", password: "password" };
  const extras = {
    role: "ADMIN",
    user_metadata: { role: "ADMIN" },
    companyId: "company",
    redirectTo: "https://attacker.test",
    options: {},
  };
  for (const url of ["/auth/signup", "/auth/login"]) {
    for (const payload of [
      { email: "invalid", password: "password" },
      { ...base, password: "" },
      ...Object.entries(extras).map(([key, value]) => ({ ...base, [key]: value })),
    ]) {
      const result = await app.inject({ method: "POST", url, payload });
      assert.equal(result.statusCode, 400);
      assert.equal(result.json().error.code, "VALIDATION_ERROR");
      assert.equal(result.headers["cache-control"], "no-store");
    }
  }
  for (const payload of [{}, { refresh_token: "" }, { refresh_token: "token", role: "ADMIN" }]) {
    assert.equal(
      (await app.inject({ method: "POST", url: "/auth/refresh", payload })).statusCode,
      400,
    );
  }
  assert.equal(calls, 0);
});

test("production omits session routes and OpenAPI operations without invoking provider", async (t) => {
  const sessions = fakeSessions();
  sessions.login = async () => {
    throw new Error("Must not call provider");
  };
  const app = buildApp({
    env: { ...testEnvironment, NODE_ENV: "production" },
    logger: false,
    sessions,
  });
  t.after(() => app.close());
  for (const operation of ["signup", "login", "refresh"]) {
    assert.equal(
      (await app.inject({ method: "POST", url: `/auth/${operation}`, payload: {} })).statusCode,
      404,
    );
  }
  const doc = (await app.inject("/docs/json")).json();
  assert.ok(!Object.keys(doc.paths).some((path) => path.startsWith("/auth/")));
});

test("attempt limits reject requests before gateway and do not limit health", async (t) => {
  let calls = 0;
  const sessions = fakeSessions();
  const original = sessions.login;
  sessions.login = async (credentials) => {
    calls++;
    return original(credentials);
  };
  const app = buildApp({
    env: { ...testEnvironment, AUTH_RATE_LIMIT_MAX: 2 },
    logger: false,
    sessions,
  });
  t.after(() => app.close());
  const request = {
    method: "POST" as const,
    url: "/auth/login",
    payload: { email: "user@example.test", password: "password" },
  };
  assert.equal((await app.inject(request)).statusCode, 200);
  assert.equal((await app.inject(request)).statusCode, 200);
  const limited = await app.inject(request);
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.json().error.code, "AUTH_RATE_LIMITED");
  assert.equal(limited.headers["cache-control"], "no-store");
  assert.ok(limited.headers["retry-after"]);
  assert.equal(calls, 2);
  assert.equal((await app.inject("/health")).statusCode, 200);
});

test("session errors and logs exclude emails, passwords, tokens and raw SDK errors", async (t) => {
  const lines: string[] = [];
  const fixture = sessionFixture("email-sentinel@example.test");
  const sessions = fakeSessions(fixture);
  const app = buildApp({
    env: testEnvironment,
    sessions,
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
  const credentials = { email: fixture.user.email, password: "password-sentinel" };
  const login = await app.inject({ method: "POST", url: "/auth/login", payload: credentials });
  assert.equal(login.statusCode, 200);
  sessions.login = async () => {
    throw new ApiError(403, "EMAIL_CONFIRMATION_REQUIRED", "Email confirmation is required");
  };
  assert.equal(
    (await app.inject({ method: "POST", url: "/auth/login", payload: credentials })).statusCode,
    403,
  );
  sessions.refresh = async () => {
    throw new Error("sdk-password-token-sentinel");
  };
  const failed = await app.inject({
    method: "POST",
    url: "/auth/refresh",
    payload: { refresh_token: fixture.session.refresh_token },
  });
  assert.equal(failed.statusCode, 500);
  assert.equal(failed.headers["cache-control"], "no-store");
  assert.equal(failed.json().error.requestId, failed.headers["x-request-id"]);
  for (const secret of [
    fixture.user.email!,
    "password-sentinel",
    fixture.session.access_token,
    fixture.session.refresh_token,
    "sdk-password-token-sentinel",
  ]) {
    assert.ok(!lines.join("").includes(secret));
    assert.ok(!failed.body.includes(secret));
  }
});
