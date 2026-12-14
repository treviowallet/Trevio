import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createAuthGateway } from "../../src/gateways/supabase-auth.js";
import { createPrivyIdentityGateway } from "../../src/gateways/privy-identity.js";
import { parseEnvironment } from "../../src/config/env.js";
import { testEnvironmentInput } from "../support/environment.js";

const env = parseEnvironment({
  ...testEnvironmentInput,
  PRIVY_APP_ID: "test-app",
  PRIVY_APP_SECRET: "test-secret",
});
const userId = randomUUID();
const privyUserId = "did:privy:identity-fixture";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
function token(changes: Record<string, unknown> = {}) {
  const header = Buffer.from(JSON.stringify({ alg: "ES256", kid: "privy-proof-test" })).toString(
    "base64url",
  );
  const body = Buffer.from(
    JSON.stringify({
      sub: userId,
      iss: `${env.SUPABASE_URL}/auth/v1`,
      aud: "authenticated",
      role: "authenticated",
      session_id: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + 300,
      ...changes,
    }),
  ).toString("base64url");
  return `${header}.${body}.${sign("sha256", Buffer.from(`${header}.${body}`), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url")}`;
}

test("identity proof checks signed Supabase JWT before Privy and binds external UUID, not Privy DID", async (t) => {
  let lookups = 0;
  let accountUserId = userId;
  let verified = true;
  const auth = createAuthGateway(env, {
    fetch: async (input) => {
      if (String(input).endsWith("/.well-known/jwks.json"))
        return Response.json({
          keys: [
            {
              ...publicKey.export({ format: "jwk" }),
              kid: "privy-proof-test",
              alg: "ES256",
              use: "sig",
            },
          ],
        });
      assert.equal(String(input), `${env.SUPABASE_URL}/auth/v1/user`);
      return Response.json({
        id: userId,
        email: "admin@example.test",
        email_confirmed_at: verified ? "2026-01-01T00:00:00Z" : null,
        aud: "authenticated",
        role: "authenticated",
        app_metadata: {},
        user_metadata: {},
        created_at: "2026-01-01T00:00:00Z",
      });
    },
  });
  const privy = createPrivyIdentityGateway(env, async (input, init) => {
    lookups++;
    assert.equal(String(input), `https://api.privy.io/v1/users/${encodeURIComponent(privyUserId)}`);
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      `Basic ${Buffer.from("test-app:test-secret").toString("base64")}`,
    );
    return Response.json({
      id: privyUserId,
      linked_accounts: [{ type: "custom_auth", custom_user_id: accountUserId }],
      email: "must-not-be-returned@example.test",
    });
  });
  const app = buildApp({ env, auth, privyIdentity: privy, logger: false });
  t.after(() => app.close());
  let ip = 1;
  const call = (jwt?: string, id = privyUserId) =>
    app.inject({
      method: "POST",
      remoteAddress: `127.0.0.${ip++}`,
      url: "/onboarding/privy/identity",
      headers: jwt ? { authorization: `Bearer ${jwt}` } : {},
      payload: { privyUserId: id },
    });
  for (const jwt of [
    undefined,
    "malformed",
    token({ exp: 1 }),
    token({ iss: "https://other-project.supabase.co/auth/v1" }),
    token({ aud: "service_role" }),
    token({ role: "service_role" }),
    token().slice(0, -6) + "broken",
  ]) {
    assert.equal((await call(jwt)).statusCode, 401);
  }
  assert.equal(lookups, 0);
  assert.equal((await call(token(), "../../wallets")).statusCode, 400);
  verified = false;
  assert.equal((await call(token())).statusCode, 403);
  assert.equal(lookups, 0);
  verified = true;
  accountUserId = randomUUID();
  const mismatch = await call(token());
  assert.equal(mismatch.statusCode, 403);
  assert.equal(mismatch.json().error.code, "PRIVY_IDENTITY_MISMATCH");
  accountUserId = userId;
  const success = await call(token());
  assert.equal(success.statusCode, 200, success.body);
  assert.equal(success.headers["cache-control"], "no-store");
  assert.deepEqual(success.json(), {
    supabaseUserId: userId,
    privyUserId,
    linked: true,
    paymentsEnabled: false,
  });
  assert(!success.body.includes("test-secret"));
  assert(!success.body.includes("must-not-be-returned"));
});

test("Privy proof is absent in production and provider failures are sanitized", async (t) => {
  const production = buildApp({
    env: { ...env, NODE_ENV: "production", DB_SSL: "verify", PORT: 3000 },
    logger: false,
  });
  t.after(() => production.close());
  assert.equal(
    (
      await production.inject({
        method: "POST",
        url: "/onboarding/privy/identity",
        payload: { privyUserId },
      })
    ).statusCode,
    404,
  );
  for (const transport of [
    async () => {
      throw new Error("Authorization: Basic SECRET");
    },
    async () => new Response("SECRET", { status: 401 }),
    async () => new Response("SECRET", { status: 429 }),
  ]) {
    const gateway = createPrivyIdentityGateway(env, transport);
    await assert.rejects(
      gateway.verifyLink(userId, privyUserId),
      (error: unknown) =>
        error instanceof Error &&
        !error.message.includes("SECRET") &&
        "code" in error &&
        error.code === "PRIVY_IDENTITY_UNAVAILABLE",
    );
  }
});

test("wallet preparation requires verified identity, binds the server user and rejects owner overrides", async (t) => {
  let verified = true,
    calls = 0;
  const app = buildApp({
    env,
    logger: false,
    auth: {
      authenticate: async (value) => {
        if (value !== "valid-proof-token") throw Object.assign(new Error(), { statusCode: 401 });
        return { userId, token: value };
      },
      currentUser: async () => ({ userId, email: "admin@example.test", emailVerified: verified }),
    },
    privyIdentity: {
      verifyLink: async (id, privyId) => {
        assert.equal(id, userId);
        assert.equal(privyId, privyUserId);
      },
    },
    privyWalletProof: {
      wallet: async (id, privyId, create) => {
        calls++;
        assert.equal(id, userId);
        assert.equal(privyId, privyUserId);
        assert.equal(create, true);
        return {
          walletId: "proof-wallet-1",
          walletAddress: "public-wallet",
          ownerQuorumId: "owner-quorum-1",
          signerQuorumId: "signer-quorum-1",
          controllerVerified: true,
          delegation: "NONE",
          policyId: null,
          paymentsEnabled: false,
        };
      },
      preparePolicy: async () => {
        throw new Error("Unexpected operation");
      },
    },
  });
  t.after(() => app.close());
  const payload = { privyUserId, action: "prepare" };
  const missing = await app.inject({
    method: "POST",
    url: "/onboarding/privy/wallet",
    payload,
  });
  assert.equal(missing.statusCode, 401);
  verified = false;
  const unverified = await app.inject({
    method: "POST",
    url: "/onboarding/privy/wallet",
    headers: { authorization: "Bearer valid-proof-token" },
    payload,
  });
  assert.equal(unverified.statusCode, 403);
  assert.equal(calls, 0);
  verified = true;
  const extra = await app.inject({
    method: "POST",
    url: "/onboarding/privy/wallet",
    headers: { authorization: "Bearer valid-proof-token" },
    payload: { ...payload, owner_id: "attacker" },
  });
  assert.equal(extra.statusCode, 400);
  assert.equal(calls, 0);
  const success = await app.inject({
    method: "POST",
    url: "/onboarding/privy/wallet",
    headers: { authorization: "Bearer valid-proof-token" },
    payload,
  });
  assert.equal(success.statusCode, 200, success.body);
  assert.equal(calls, 1);
  assert.equal(success.json().paymentsEnabled, false);
  assert.equal(success.headers["cache-control"], "no-store");
});
