import assert from "node:assert/strict";
import { test } from "node:test";
import {
  generateKeyPairSigner,
  getTransactionDecoder,
  getSignatureFromTransaction,
  getCompiledTransactionMessageDecoder,
} from "@solana/kit";
import { ASSOCIATED_TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import type { ServerSigner } from "../../src/modules/treasuries/signers.js";
import { createSolanaContext } from "../../src/gateways/solana/rpc.js";
import { createSolanaProvisioningGateway } from "../../src/gateways/solana/provisioning.js";
import { testEnvironment } from "../support/environment.js";
import { MAINNET_USDC_MINT, type Environment } from "../../src/config/env.js";
import { encodedAccount, rpcFixture, tokenAccount } from "../support/solana.js";

test("mainnet provisioning refuses a sandbox or external fee payer before any RPC or signature", async () => {
  const treasury = await generateKeyPairSigner(),
    feePayer = await generateKeyPairSigner();
  const env: Environment = {
    ...testEnvironment,
    SOLANA_NETWORK: "mainnet",
    USDC_MINT: MAINNET_USDC_MINT,
    PIX_MODE: "disabled",
  };
  const fixture = rpcFixture();
  const result = await createSolanaProvisioningGateway(
    env,
    createSolanaContext(env, fixture),
  ).provision(
    { walletAddress: treasury.address, network: "mainnet", tokenMint: MAINNET_USDC_MINT },
    { treasury, feePayer },
  );
  assert.equal(result.status, "PENDING");
  assert.equal(fixture.calls.length, 0);
});

async function setup(
  options: { exists?: boolean; finalize?: boolean; sol?: number; badGenesis?: boolean } = {},
) {
  const treasury = await generateKeyPairSigner();
  const payer = await generateKeyPairSigner();
  let signs = 0;
  let exists = options.exists ?? false;
  let sol = options.sol ?? 10000000;
  const feePayer: ServerSigner = {
    address: payer.address,
    signMessages: payer.signMessages,
    signTransactions: async (transactions, config) => {
      signs++;
      return payer.signTransactions(transactions, config);
    },
  };
  const fixture = rpcFixture(async (call) => {
    if (call.method === "getGenesisHash" && options.badGenesis) return "wrong-network";
    if (call.method === "getAccountInfo" && call.params[0] === payer.address)
      return {
        context: { slot: 125 },
        value: encodedAccount(new Uint8Array(), "11111111111111111111111111111111", sol),
      };
    if (call.method === "getAccountInfo" && call.params[0] !== testEnvironment.USDC_MINT)
      return { context: { slot: 125 }, value: exists ? tokenAccount(treasury.address) : null };
    if (call.method === "getLatestBlockhash")
      return {
        context: { slot: 125 },
        value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1000 },
      };
    if (call.method === "getFeeForMessage") return { context: { slot: 125 }, value: 5000 };
    if (call.method === "sendTransaction") {
      const transaction = getTransactionDecoder().decode(
        Buffer.from(call.params[0] as string, "base64"),
      );
      const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
      assert.equal(message.version, 0);
      if (message.version !== 0) throw new Error("Unexpected transaction version");
      assert.equal(message.staticAccounts[0], payer.address);
      assert.equal(message.instructions.length, 1);
      assert.equal(
        message.staticAccounts[message.instructions[0].programAddressIndex],
        ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      );
      assert.equal(message.instructions[0].data?.[0], 1);
      assert.deepEqual(Object.keys(transaction.signatures), [payer.address]);
      assert.ok(
        await crypto.subtle.verify(
          "Ed25519",
          payer.keyPair.publicKey,
          Uint8Array.from(transaction.signatures[payer.address]!),
          Uint8Array.from(transaction.messageBytes),
        ),
      );
      assert.deepEqual(call.params[1], {
        encoding: "base64",
        skipPreflight: false,
        maxRetries: 0n,
      });
      if (options.finalize) exists = true;
      return getSignatureFromTransaction(transaction);
    }
    return undefined;
  });
  const context = createSolanaContext(testEnvironment, fixture);
  const gateway = createSolanaProvisioningGateway(testEnvironment, context);
  const input = {
    walletAddress: treasury.address,
    network: "devnet" as const,
    tokenMint: testEnvironment.USDC_MINT,
  };
  const provision = () => gateway.provision(input, { treasury, feePayer });
  return {
    treasury,
    payer,
    fixture,
    context,
    gateway,
    input,
    provision,
    signs: () => signs,
    fund: () => {
      sol = 10000000;
    },
  };
}

test("provisioning signs only idempotent ATA creation and returns READY only after finalized verified account", async () => {
  const fixture = await setup({ finalize: true });
  const first = await fixture.provision();
  assert.equal(first.status, "READY");
  if (first.status !== "READY") return;
  assert.equal(first.walletAddress, fixture.treasury.address);
  assert.equal(first.feePayerAddress, fixture.payer.address);
  assert.equal(first.requiredFeeLamports, 2044280n);
  assert.equal(fixture.signs(), 1);
  const second = await fixture.provision();
  assert.equal(second.status, "READY");
  if (second.status !== "READY") return;
  assert.equal(second.tokenAccountAddress, first.tokenAccountAddress);
  assert.equal(fixture.signs(), 1);
  assert.equal(fixture.fixture.calls.filter((call) => call.method === "sendTransaction").length, 1);
});

test("RPC submission success with absent finalized ATA remains PENDING", async () => {
  const fixture = await setup();
  assert.deepEqual(await fixture.provision(), { status: "PENDING", code: "ATA_PENDING" });
  assert.equal(fixture.signs(), 1);
  assert.equal(fixture.fixture.calls.filter((call) => call.method === "sendTransaction").length, 1);
});

test("recipient ATA creation requires only the fee payer, without a recipient private key", async () => {
  const fixture = await setup({ finalize: true });
  const result = await fixture.gateway.provisionRecipient(fixture.treasury.address, fixture.payer);
  assert.equal(result.status, "READY");
  if (result.status === "READY") assert.equal(result.walletAddress, fixture.treasury.address);
  assert.equal(fixture.fixture.calls.filter((call) => call.method === "sendTransaction").length, 1);
});

test("insufficient SOL prevents signing/broadcast and retry preserves the same wallet and ATA", async () => {
  const fixture = await setup({ sol: 0, finalize: true });
  assert.deepEqual(await fixture.provision(), { status: "PENDING", code: "INSUFFICIENT_SOL" });
  assert.equal(fixture.signs(), 0);
  assert.equal(fixture.fixture.calls.filter((call) => call.method === "sendTransaction").length, 0);
  const before = await fixture.context.tokenAddress(fixture.treasury.address);
  fixture.fund();
  const retry = await fixture.provision();
  assert.equal(retry.status, "READY");
  if (retry.status === "READY") assert.equal(retry.tokenAccountAddress, before.ata);
});

test("already initialized ATA is verified without a new signature or submission", async () => {
  const fixture = await setup({ exists: true });
  const result = await fixture.provision();
  assert.equal(result.status, "READY");
  if (result.status === "READY") assert.equal(result.requiredFeeLamports, 5000n);
  assert.equal(fixture.signs(), 0);
});

test("wrong cluster/request and aborted operation cannot sign or activate a Treasury", async () => {
  const wrong = await setup({ badGenesis: true });
  assert.deepEqual(await wrong.provision(), { status: "PENDING", code: "RPC_UNAVAILABLE" });
  assert.equal(wrong.signs(), 0);
  const fixture = await setup();
  assert.deepEqual(
    await fixture.gateway.provision(
      { ...fixture.input, walletAddress: fixture.payer.address },
      { treasury: fixture.treasury, feePayer: fixture.payer },
    ),
    { status: "PENDING", code: "RPC_UNAVAILABLE" },
  );
  assert.deepEqual(
    await fixture.gateway.provision(
      fixture.input,
      { treasury: fixture.treasury, feePayer: fixture.payer },
      AbortSignal.abort(),
    ),
    { status: "PENDING", code: "RPC_UNAVAILABLE" },
  );
  assert.equal(fixture.fixture.calls.length, 0);
  assert.equal(fixture.signs(), 0);
});
