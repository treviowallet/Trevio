import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { createSessionGateway } from "../../src/gateways/supabase-session.js";
import { testEnvironment } from "../support/environment.js";
import { sessionFixture } from "../support/sessions.js";

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" },
  });
}
function sdkUser(id: string, email: string) {
  return {
    id,
    email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { private: "excluded-metadata" },
    user_metadata: { role: "ADMIN" },
    created_at: "2026-10-08T00:00:00Z",
  };
}

test("signup uses publishable key and fixed server redirect, projects user and preserves nullable session", async () => {
  const id = randomUUID();
  const email = "user@example.test";
  let withSession = false;
  const gateway = createSessionGateway(testEnvironment, {
    fetch: async (url, init) => {
      assert.equal(
        new Headers(init?.headers).get("apikey"),
        testEnvironment.SUPABASE_PUBLISHABLE_KEY,
      );
      assert.equal(
        new URL(String(url)).searchParams.get("redirect_to"),
        testEnvironment.FRONTEND_URL,
      );
      const body = JSON.parse(init?.body as string);
      assert.equal(body.email, email);
      assert.equal(body.password, "password-sentinel");
      assert.deepEqual(body.data, {});
      assert.equal(body.role, undefined);
      const user = sdkUser(id, email);
      return response(withSession ? { ...sessionFixture(email, id).session, user } : { user });
    },
  });
  const signup = await gateway.signup({ email, password: "password-sentinel" });
  assert.deepEqual(signup, { user: { id, email }, session: null, requiresEmailConfirmation: true });
  withSession = true;
  const active = await gateway.signup({ email, password: "password-sentinel" });
  assert.equal(active.requiresEmailConfirmation, false);
  assert.ok(active.session?.access_token);
  assert.ok(!JSON.stringify(active).includes("excluded-metadata"));
});

test("concurrent login and refresh use independent SDK sessions for different users", async () => {
  const first = sessionFixture("first@example.test");
  const second = sessionFixture("second@example.test");
  const network: { method: string; input: string }[] = [];
  const gateway = createSessionGateway(testEnvironment, {
    fetch: async (url, init) => {
      const method = new URL(String(url)).searchParams.get("grant_type")!;
      const body = JSON.parse(init?.body as string);
      const input = body.email ?? body.refresh_token;
      network.push({ method, input });
      const fixture =
        input === first.user.email || input === first.session.refresh_token ? first : second;
      await new Promise((resolve) => setTimeout(resolve, fixture === first ? 10 : 1));
      return response({ ...fixture.session, user: sdkUser(fixture.user.id, fixture.user.email!) });
    },
  });
  const logins = await Promise.all([
    gateway.login({ email: first.user.email!, password: "first-password" }),
    gateway.login({ email: second.user.email!, password: "second-password" }),
  ]);
  assert.deepEqual(logins, [first, second]);
  const signups = await Promise.all([
    gateway.signup({ email: first.user.email!, password: "first-password" }),
    gateway.signup({ email: second.user.email!, password: "second-password" }),
  ]);
  assert.deepEqual(signups, [
    { ...first, requiresEmailConfirmation: false },
    { ...second, requiresEmailConfirmation: false },
  ]);
  const refreshes = await Promise.all([
    gateway.refresh(first.session.refresh_token),
    gateway.refresh(second.session.refresh_token),
  ]);
  assert.deepEqual(refreshes, [first, second]);
  assert.equal(network.length, 6);
  assert.deepEqual(
    network
      .slice(4)
      .map((call) => call.input)
      .sort(),
    [first.session.refresh_token, second.session.refresh_token].sort(),
  );
});

test("provider errors are sanitized and account existence is not revealed by signup", async () => {
  const cases = [
    {
      operation: "login",
      status: 400,
      code: "invalid_credentials",
      expected: 401,
      publicCode: "INVALID_CREDENTIALS",
    },
    {
      operation: "login",
      status: 400,
      code: "email_not_confirmed",
      expected: 403,
      publicCode: "EMAIL_CONFIRMATION_REQUIRED",
    },
    {
      operation: "refresh",
      status: 400,
      code: "refresh_token_not_found",
      expected: 401,
      publicCode: "INVALID_REFRESH_TOKEN",
    },
    {
      operation: "refresh",
      status: 400,
      code: "refresh_token_already_used",
      expected: 401,
      publicCode: "INVALID_REFRESH_TOKEN",
    },
    {
      operation: "refresh",
      status: 400,
      code: "session_expired",
      expected: 401,
      publicCode: "INVALID_REFRESH_TOKEN",
    },
    {
      operation: "signup",
      status: 422,
      code: "user_already_exists",
      expected: 400,
      publicCode: "AUTH_SIGNUP_REJECTED",
    },
    {
      operation: "signup",
      status: 422,
      code: "weak_password",
      expected: 400,
      publicCode: "PASSWORD_REQUIREMENTS_NOT_MET",
    },
    {
      operation: "login",
      status: 429,
      code: "over_request_rate_limit",
      expected: 429,
      publicCode: "AUTH_RATE_LIMITED",
    },
    {
      operation: "refresh",
      status: 503,
      code: "unexpected_failure",
      expected: 502,
      publicCode: "AUTH_UNAVAILABLE",
    },
  ] as const;
  for (const scenario of cases) {
    let calls = 0;
    const gateway = createSessionGateway(testEnvironment, {
      fetch: async () => {
        calls++;
        return response({ code: scenario.code, msg: "private-provider-secret" }, scenario.status);
      },
    });
    const operation =
      scenario.operation === "refresh"
        ? gateway.refresh("invalid-token")
        : gateway[scenario.operation]({ email: "user@example.test", password: "password" });
    await assert.rejects(operation, (error: unknown) => {
      const e = error as { statusCode: number; code: string; message: string };
      assert.equal(e.statusCode, scenario.expected);
      assert.equal(e.code, scenario.publicCode);
      assert.ok(!e.message.includes("private-provider-secret"));
      return true;
    });
    assert.equal(calls, 1);
  }
});

test("transport failure and timeout abort network work without SDK refresh retries", async () => {
  let calls = 0;
  const unavailable = createSessionGateway(testEnvironment, {
    fetch: async () => {
      calls++;
      throw new Error("private-network-url-secret");
    },
  });
  await assert.rejects(unavailable.refresh("token"), { statusCode: 502, code: "AUTH_UNAVAILABLE" });
  assert.equal(calls, 1);
  let aborted = false;
  const timeout = createSessionGateway(
    { ...testEnvironment, AUTH_REQUEST_TIMEOUT_MS: 100 },
    {
      fetch: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init!.signal!.addEventListener(
            "abort",
            () => {
              aborted = true;
              reject(new Error("private-token-secret"));
            },
            { once: true },
          );
        }),
    },
  );
  await assert.rejects(timeout.refresh("token"), { statusCode: 504, code: "AUTH_TIMEOUT" });
  assert.equal(aborted, true);
});

test("malformed or missing session data fails closed without exposing SDK payload", async () => {
  const gateway = createSessionGateway(testEnvironment, {
    fetch: async () =>
      response({
        user: sdkUser(randomUUID(), "user@example.test"),
        access_token: "token-without-refresh",
      }),
  });
  await assert.rejects(gateway.login({ email: "user@example.test", password: "password" }), {
    statusCode: 502,
    code: "AUTH_UNAVAILABLE",
  });
});
