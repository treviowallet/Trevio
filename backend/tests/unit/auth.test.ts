import assert from "node:assert/strict";
import { generateKeyPairSync, sign, randomUUID } from "node:crypto";
import { test } from "node:test";
import { createAuthGateway } from "../../src/gateways/supabase-auth.js";
import { testEnvironment } from "../support/environment.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  alg: "RS256",
  kid: "fixture-key",
  use: "sig",
};
const userId = randomUUID();
function jwt(changes: Record<string, unknown> = {}, key = privateKey): string {
  const head = Buffer.from(
    JSON.stringify({ alg: "RS256", kid: "fixture-key", typ: "JWT" }),
  ).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      sub: userId,
      iss: `${testEnvironment.SUPABASE_URL}/auth/v1`,
      aud: "authenticated",
      role: "authenticated",
      session_id: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...changes,
    }),
  ).toString("base64url");
  const bytes = `${head}.${body}`;
  return `${bytes}.${sign("RSA-SHA256", Buffer.from(bytes), key).toString("base64url")}`;
}

test("Supabase getClaims verifies actual signed JWT fixture against fake JWKS and rejects tampering/project/machine/expiry", async () => {
  const requested: string[] = [];
  const auth = createAuthGateway(testEnvironment, {
    fetch: async (input) => {
      const url = String(input);
      requested.push(url);
      if (!url.endsWith("/.well-known/jwks.json")) throw new Error("Unexpected Auth network call");
      return new Response(JSON.stringify({ keys: [jwk] }), {
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  const token = jwt({ user_metadata: { role: "ADMIN" } });
  assert.deepEqual(await auth.authenticate(token), { userId, token });
  assert.ok(requested.some((url) => url.endsWith("/auth/v1/.well-known/jwks.json")));
  const wrongPrivate = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const invalid = [
    jwt({ exp: 1 }),
    jwt({ iss: "https://other-project.supabase.co/auth/v1" }),
    jwt({ aud: "service_role" }),
    jwt({ role: "service_role" }),
    jwt({ sub: "machine" }),
    jwt({ session_id: null }),
    jwt({ is_anonymous: true }),
    jwt({ nbf: Math.floor(Date.now() / 1000) + 500 }),
    jwt({}, wrongPrivate),
    "malformed",
  ];
  for (const value of invalid)
    await assert.rejects(auth.authenticate(value), {
      statusCode: 401,
      code: "INVALID_ACCESS_TOKEN",
    });
});

test("currentUser uses getUser with each explicit token and current verified email", async () => {
  const tokens: string[] = [];
  const auth = createAuthGateway(
    { ...testEnvironment, SUPABASE_URL: "https://current-user-test.supabase.co" },
    {
      fetch: async (input, init) => {
        assert.ok(String(input).endsWith("/auth/v1/user"));
        tokens.push(new Headers(init?.headers).get("Authorization")!);
        return new Response(
          JSON.stringify({
            id: userId,
            email: " User@Example.Test ",
            email_confirmed_at: "2026-01-01T00:00:00Z",
            aud: "authenticated",
            role: "authenticated",
            app_metadata: {},
            user_metadata: {},
            created_at: "2026-01-01Z",
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    },
  );
  const result = await auth.currentUser("first-token");
  assert.deepEqual(result, { userId, email: "user@example.test", emailVerified: true });
  await auth.currentUser("second-token");
  assert.deepEqual(tokens, ["Bearer first-token", "Bearer second-token"]);
});
