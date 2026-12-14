import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { getBase58Decoder } from "@solana/kit";
import {
  createPrivyWalletProofGateway,
  proofRules,
  validateProofPolicy,
} from "../../src/gateways/privy-wallet-proof.js";
import {
  OfflineProofError,
  runOfflineWalletProof,
} from "../../src/gateways/privy-proof-signing.js";
import { testEnvironment } from "../support/environment.js";
import { DEVNET_GENESIS_HASH } from "../../src/gateways/solana/rpc.js";
import {
  readControllerReference,
  verifyControllerReference,
} from "../../src/gateways/privy-controller-proof.js";

const canonicalize = createRequire(import.meta.url)("canonicalize") as (value: unknown) => string;
const userId = randomUUID(),
  privyUserId = "did:privy:proof-user";
const walletId = "wallet-proof-0001",
  ownerId = "owner-quorum-0001",
  signerId = "server-quorum-0001",
  policyId = "proof-policy-0001";
const solana = generateKeyPairSync("ed25519");
const publicBytes = solana.publicKey.export({ type: "spki", format: "der" }).subarray(-32);
const walletAddress = getBase58Decoder().decode(publicBytes);
const authKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const privateKey = authKey.privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const env = {
  ...testEnvironment,
  PRIVY_APP_ID: "test-app",
  PRIVY_APP_SECRET: "private-app-sentinel",
  PRIVY_SIGNER_QUORUM_ID: signerId,
};

function fixture() {
  const wallet = {
    id: walletId,
    address: walletAddress,
    external_id: `trevio-proof-${userId}`,
    chain_type: "solana",
    owner_id: ownerId,
    policy_ids: [],
    archived_at: null,
    additional_signers: [] as { signer_id: string; override_policy_ids: string[] }[],
  };
  const policy = {
    id: policyId,
    owner_id: ownerId,
    chain_type: "solana",
    version: "1.0",
    rules: structuredClone(proofRules),
  };
  const state = {
    exists: false,
    lostCreateResponse: false,
    creations: 0,
    signed: 0,
    ownerUpdates: 0,
    wrongGenesis: false,
    corruptSignature: false,
    permitOwnerUpdate: false,
    ownerGuardStatus: 403,
    ownerGuardBody: { code: "invalid_data", error: "Invalid authorization signatures" },
    authorizationKeys: [] as unknown[],
    userIds: [privyUserId],
    linkedUserId: userId,
  };
  const calls: { url: string; method: string; body: Record<string, unknown> | undefined }[] = [];
  const transport: typeof fetch = async (input, init) => {
    const url = String(input),
      method = init?.method ?? "GET";
    const body = init?.body
      ? (JSON.parse(String(init.body)) as Record<string, unknown>)
      : undefined;
    calls.push({ url, method, body });
    assert.equal(init?.redirect, "error");
    if (url === env.SOLANA_RPC_URL) {
      assert.equal(body?.method, "getGenesisHash");
      return Response.json({ result: state.wrongGenesis ? "wrong-cluster" : DEVNET_GENESIS_HASH });
    }
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString("base64")}`,
    );
    const path = new URL(url).pathname.replace("/v1/", "");
    if (path === `users/${encodeURIComponent(privyUserId)}`)
      return Response.json({
        id: privyUserId,
        linked_accounts: [{ type: "custom_auth", custom_user_id: state.linkedUserId }],
      });
    if (
      path === `wallets/ext_wal_${wallet.external_id}` ||
      (path === `wallets/${walletId}` && method === "GET")
    )
      return state.exists ? Response.json(wallet) : new Response(null, { status: 404 });
    if (path === "wallets" && method === "POST") {
      state.creations++;
      assert.deepEqual(body?.owner, { user_id: privyUserId });
      assert.equal(body?.external_id, wallet.external_id);
      assert(new Headers(init?.headers).has("privy-idempotency-key"));
      assert(!("additional_signers" in body!));
      state.exists = true;
      if (state.lostCreateResponse) throw new Error("private-app-sentinel");
      return Response.json(wallet);
    }
    if (path === `key_quorums/${ownerId}`)
      return Response.json({
        id: ownerId,
        authorization_threshold: 1,
        user_ids: state.userIds,
        authorization_keys: state.authorizationKeys,
      });
    if (path === "policies" && method === "POST") {
      assert.equal(body?.owner_id, ownerId);
      assert.deepEqual(body?.rules, proofRules);
      assert(new Headers(init?.headers).has("privy-idempotency-key"));
      return Response.json(policy);
    }
    if (path === `policies/${policyId}`) return Response.json(policy);
    if (
      path === `wallets/${walletId}/rpc` ||
      (path === `wallets/${walletId}` && method === "PATCH")
    ) {
      const headers = new Headers(init?.headers),
        expiry = headers.get("privy-request-expiry");
      assert(Number(expiry) > Date.now());
      const payload = canonicalize({
        version: 1,
        method,
        url,
        body,
        headers: { "privy-app-id": env.PRIVY_APP_ID, "privy-request-expiry": expiry },
      });
      assert(
        verify(
          "sha256",
          Buffer.from(payload),
          authKey.publicKey,
          Buffer.from(headers.get("privy-authorization-signature")!, "base64"),
        ),
      );
      if (method === "PATCH") {
        state.ownerUpdates++;
        assert.deepEqual(body, { owner_id: ownerId });
        return Response.json(state.ownerGuardBody, {
          status: state.permitOwnerUpdate ? 200 : state.ownerGuardStatus,
        });
      }
      assert.equal(body?.method, "signMessage");
      if (!wallet.additional_signers.length) return new Response(null, { status: 403 });
      state.signed++;
      const params = body?.params as { message: string; encoding: string };
      assert.equal(params.encoding, "base64");
      const message = Buffer.from(params.message, "base64");
      assert(message.toString().startsWith("Trevio delegation proof v1\n"));
      const signature = state.corruptSignature
        ? Buffer.alloc(64)
        : sign(null, message, solana.privateKey);
      return Response.json({
        method: "signMessage",
        data: { signature: signature.toString("base64"), encoding: "base64" },
      });
    }
    throw new Error("Unexpected proof request");
  };
  return { wallet, policy, state, calls, transport };
}

test("proof creation is user-owned, stable after lost response and never grants a signer", async () => {
  const f = fixture();
  f.state.lostCreateResponse = true;
  const gateway = createPrivyWalletProofGateway(env, f.transport);
  const first = await gateway.wallet(userId, privyUserId, true);
  assert.equal(first.controllerVerified, true);
  assert.equal(first.delegation, "NONE");
  assert.equal(first.paymentsEnabled, false);
  assert.deepEqual(await gateway.wallet(userId, privyUserId, true), first);
  assert.equal(f.state.creations, 1);
  assert(!f.calls.some((call) => call.url.endsWith("/rpc")));
});

test("transaction policy preparation keeps the human owner and never grants automatically; inspection distinguishes it from messages", async () => {
  const f = fixture();
  f.state.exists = true;
  let candidate: unknown;
  const transport: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/policies") && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      assert.equal(body.owner_id, ownerId);
      assert.equal(body.rules[0].method, "signTransaction");
      candidate = { ...body, id: policyId };
      return Response.json(candidate);
    }
    if (String(url).endsWith(`/policies/${policyId}`)) return Response.json(candidate);
    return f.transport(url, init);
  };
  const gateway = createPrivyWalletProofGateway(env, transport);
  const policy = await gateway.prepareTransactionPolicy!(userId, privyUserId);
  assert.equal(policy.policyId, policyId);
  assert.deepEqual(f.wallet.additional_signers, []);
  f.wallet.additional_signers = [{ signer_id: signerId, override_policy_ids: [policyId] }];
  assert.equal((await gateway.wallet(userId, privyUserId, false)).delegation, "SCOPED_TRANSACTION");
  await assert.rejects(gateway.prepareTransactionPolicy!(userId, privyUserId));
  assert(!f.calls.some((call) => call.method === "PATCH" || call.url.endsWith("/rpc")));
});

test("proof refuses another controller, ownerless/app-owned wallets and a mixed owner quorum", async () => {
  for (const mutate of [
    (f: ReturnType<typeof fixture>) => {
      f.state.userIds = ["did:privy:someone-else"];
    },
    (f: ReturnType<typeof fixture>) => {
      f.wallet.owner_id = signerId;
    },
    (f: ReturnType<typeof fixture>) => {
      f.wallet.owner_id = "";
    },
    (f: ReturnType<typeof fixture>) => {
      f.state.authorizationKeys = [{ public_key: "server-key" }];
    },
    (f: ReturnType<typeof fixture>) => {
      f.wallet.external_id = "some-other-wallet";
    },
  ]) {
    const f = fixture();
    f.state.exists = true;
    mutate(f);
    await assert.rejects(
      createPrivyWalletProofGateway(env, f.transport).wallet(userId, privyUserId, false),
    );
    assert.equal(f.state.signed, 0);
  }
});

test("policy is user-controlled and only permits bounded proof messages; expanded policy is refused", async () => {
  const f = fixture();
  f.state.exists = true;
  const gateway = createPrivyWalletProofGateway(env, f.transport);
  assert.deepEqual(await gateway.preparePolicy(userId, privyUserId), {
    policyId,
    signerQuorumId: signerId,
  });
  for (const change of [
    { ...f.policy, owner_id: signerId },
    { ...f.policy, rules: [...f.policy.rules, ...f.policy.rules] },
    { ...f.policy, rules: [{ ...f.policy.rules[0], method: "signTransaction" }] },
    { ...f.policy, rules: [{ ...f.policy.rules[0], conditions: [] }] },
  ])
    assert.throws(() => validateProofPolicy(change, ownerId));
  f.wallet.additional_signers = [{ signer_id: "unknown-signer", override_policy_ids: [] }];
  assert.equal((await gateway.wallet(userId, privyUserId, false)).delegation, "UNEXPECTED");
  await assert.rejects(gateway.preparePolicy(userId, privyUserId));
});

test("offline proof uses only the server key, verifies Ed25519 and cannot change owner", async () => {
  const f = fixture();
  f.state.exists = true;
  f.wallet.additional_signers = [{ signer_id: signerId, override_policy_ids: [policyId] }];
  const result = await runOfflineWalletProof(env, walletId, privateKey, "allowed", f.transport);
  assert.deepEqual(result, {
    delegation: "SCOPED",
    signatureVerified: true,
    ownerUpdateRejected: true,
    paymentsEnabled: false,
  });
  assert.equal(f.state.signed, 1);
  assert.equal(f.state.ownerUpdates, 1);
  assert(!JSON.stringify(f.calls).includes("user_jwts"));
  f.wallet.additional_signers = [];
  assert.deepEqual(await runOfflineWalletProof(env, walletId, privateKey, "denied", f.transport), {
    delegation: "NONE",
    providerRejected: true,
    paymentsEnabled: false,
  });
  assert.equal(f.state.signed, 1);
});

test("owner guard recognizes Privy quorum 401 but rejects unrelated failures with safe diagnostics", async () => {
  for (const status of [401, 400, 500]) {
    const f = fixture();
    f.state.exists = true;
    f.wallet.additional_signers = [{ signer_id: signerId, override_policy_ids: [policyId] }];
    f.state.ownerGuardStatus = status;
    if (status === 401) {
      assert.equal(
        (await runOfflineWalletProof(env, walletId, privateKey, "allowed", f.transport))
          .ownerUpdateRejected,
        true,
      );
      f.state.ownerGuardBody = { code: "invalid_app_credentials", error: "private-app-sentinel" };
    }
    await assert.rejects(
      runOfflineWalletProof(env, walletId, privateKey, "allowed", f.transport),
      (error: unknown) => {
        assert(error instanceof OfflineProofError);
        assert.equal(error.stage, "limite_de_autoridade");
        assert.equal(error.httpStatus, status);
        assert(!error.message.includes("private-app-sentinel"));
        return true;
      },
    );
  }
});

test("revoked wallet RPC recognizes code-less quorum 401 and rejects unrelated authentication failures", async () => {
  const f = fixture();
  f.state.exists = true;
  f.wallet.additional_signers = [{ signer_id: signerId, override_policy_ids: [policyId] }];
  assert.equal(
    (await runOfflineWalletProof(env, walletId, privateKey, "allowed", f.transport))
      .signatureVerified,
    true,
  );
  f.wallet.additional_signers = [];
  let rejection: unknown = { error: "Invalid authorization signatures" };
  const transport: typeof fetch = async (input, init) => {
    const response = await f.transport(input, init);
    if (String(input).endsWith("/rpc") && init?.method === "POST") {
      await response.body?.cancel();
      return Response.json(rejection, { status: 401 });
    }
    return response;
  };
  assert.deepEqual(await runOfflineWalletProof(env, walletId, privateKey, "denied", transport), {
    delegation: "NONE",
    providerRejected: true,
    paymentsEnabled: false,
  });
  for (const body of [
    { error: "Invalid app credentials" },
    { code: "invalid_app_credentials", error: "Invalid authorization signatures" },
    { message: "Invalid authorization signatures" },
  ]) {
    rejection = body;
    await assert.rejects(runOfflineWalletProof(env, walletId, privateKey, "denied", transport));
  }
  assert.equal(f.state.signed, 1);
});

test("controller recovery reference verifies identity and never signs or mutates remote resources", async () => {
  const f = fixture();
  f.state.exists = true;
  const reference = await readControllerReference(env, walletId, f.transport);
  assert.equal(reference.supabaseUserId, userId);
  assert.equal(reference.privyUserId, privyUserId);
  assert.deepEqual(
    verifyControllerReference(reference, await readControllerReference(env, walletId, f.transport)),
    {
      controllerUnchanged: true,
      identityLinkVerified: true,
      delegation: "NONE",
      paymentsEnabled: false,
    },
  );
  for (const [key, value] of Object.entries({
    appId: "other-app",
    walletId: "other-wallet-0001",
    walletAddress: "11111111111111111111111111111111",
    supabaseUserId: randomUUID(),
    privyUserId: "did:privy:another-user",
    ownerQuorumId: "other-owner-0001",
    network: "mainnet",
    version: 2,
  }))
    assert.throws(() => verifyControllerReference(reference, { ...reference, [key]: value }));
  assert.throws(() => verifyControllerReference({ ...reference, untrusted: true }, reference));
  assert(f.calls.every((call) => call.method === "GET"));
});

test("controller recovery refuses changed identity, delegated wallet, missing wallet and production before mutation", async () => {
  for (const change of ["identity", "delegation", "missing", "production"] as const) {
    const f = fixture();
    f.state.exists = change !== "missing";
    if (change === "identity") f.state.linkedUserId = randomUUID();
    if (change === "delegation")
      f.wallet.additional_signers = [{ signer_id: signerId, override_policy_ids: [policyId] }];
    await assert.rejects(
      readControllerReference(
        change === "production" ? { ...env, NODE_ENV: "production" } : env,
        walletId,
        f.transport,
      ),
    );
    assert(f.calls.every((call) => call.method === "GET"));
    if (change === "production") assert.equal(f.calls.length, 0);
  }
});

test("offline proof fails closed on wrong network, altered signature, unexpected authority and mainnet", async () => {
  for (const mutate of [
    (f: ReturnType<typeof fixture>) => {
      f.state.wrongGenesis = true;
    },
    (f: ReturnType<typeof fixture>) => {
      f.state.corruptSignature = true;
    },
    (f: ReturnType<typeof fixture>) => {
      f.state.permitOwnerUpdate = true;
    },
  ]) {
    const f = fixture();
    f.state.exists = true;
    f.wallet.additional_signers = [{ signer_id: signerId, override_policy_ids: [policyId] }];
    mutate(f);
    await assert.rejects(runOfflineWalletProof(env, walletId, privateKey, "allowed", f.transport));
  }
  const f = fixture();
  await assert.rejects(
    runOfflineWalletProof(
      { ...env, SOLANA_NETWORK: "mainnet" },
      walletId,
      privateKey,
      "allowed",
      f.transport,
    ),
  );
  await assert.rejects(
    createPrivyWalletProofGateway({ ...env, NODE_ENV: "production" }, f.transport).wallet(
      userId,
      privyUserId,
      true,
    ),
  );
  assert.equal(f.calls.length, 0);
});
