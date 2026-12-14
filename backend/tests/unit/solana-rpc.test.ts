import assert from "node:assert/strict";
import { test } from "node:test";
import { address } from "@solana/kit";
import { AccountState } from "@solana-program/token";
import { DEVNET_USDC_MINT, MAINNET_USDC_MINT, type Environment } from "../../src/config/env.js";
import { SOLANA_NETWORKS } from "../../src/config/solana-network.js";
import { createSolanaContext } from "../../src/gateways/solana/rpc.js";
import { testEnvironment } from "../support/environment.js";
import { mintAccount, tokenAccount, encodedAccount, rpcFixture } from "../support/solana.js";

const wallet = "11111111111111111111111111111111";
const foreignWallet = DEVNET_USDC_MINT;
const context = (fixture: ReturnType<typeof rpcFixture>) =>
  createSolanaContext(testEnvironment, fixture);

test("mainnet verifies its exact genesis and native mint; a Devnet RPC cannot supply production balances", async () => {
  const env: Environment = {
    ...testEnvironment,
    SOLANA_NETWORK: "mainnet" as const,
    USDC_MINT: MAINNET_USDC_MINT,
    PIX_MODE: "disabled" as const,
  };
  const fixture = rpcFixture((call) =>
    call.method === "getGenesisHash"
      ? SOLANA_NETWORKS.mainnet.genesis
      : call.method === "getAccountInfo" && call.params[0] === MAINNET_USDC_MINT
        ? { context: { slot: 123 }, value: mintAccount() }
        : undefined,
  );
  assert.equal(await createSolanaContext(env, fixture).verify(), 123n);
  assert.equal(fixture.calls[1].params[0], MAINNET_USDC_MINT);
  const wrong = rpcFixture();
  await assert.rejects(createSolanaContext(env, wrong).verify(), {
    code: "SOLANA_NETWORK_MISMATCH",
  });
  assert.equal(wrong.calls.length, 1);
});

test("Solana SDK validates full Devnet genesis and mint before any token or fee operation", async () => {
  const fixture = rpcFixture();
  assert.equal(await context(fixture).verify(), 123n);
  assert.deepEqual(
    fixture.calls.map((call) => call.method),
    ["getGenesisHash", "getAccountInfo"],
  );
  assert.deepEqual(fixture.calls[1].params, [
    DEVNET_USDC_MINT,
    // SDK omits finalized because it is the RPC server's default commitment.
    { encoding: "base64" },
  ]);
  for (const genesis of ["mainnet", "EtWTRABZaYq6iMfeYKouRu166VU2xqa1", null]) {
    const wrong = rpcFixture((call) => (call.method === "getGenesisHash" ? genesis : undefined));
    await assert.rejects(context(wrong).inspectWallet(wallet), { code: "SOLANA_NETWORK_MISMATCH" });
    assert.equal(wrong.calls.length, 1);
  }
});

test("mint verification rejects missing, wrong program, decimals, uninitialized, executable and malformed data", async () => {
  for (const value of [
    null,
    { ...mintAccount(), owner: wallet },
    mintAccount({ decimals: 9 }),
    mintAccount({ isInitialized: false }),
    { ...mintAccount(), executable: true },
    { ...mintAccount(), data: ["bad-data", "base64"] },
    { ...mintAccount(), data: ["", "base64"] },
  ]) {
    const fixture = rpcFixture((call) =>
      call.method === "getAccountInfo" ? { context: { slot: 123 }, value } : undefined,
    );
    await assert.rejects(context(fixture).verify(), { code: "INVALID_USDC_MINT" });
    assert.equal(fixture.calls.length, 2);
  }
});

test("ATA reads use canonical derivation, finalized slot floor and exact bigint amount; absence is explicit", async () => {
  let value: ReturnType<typeof tokenAccount> | null = tokenAccount(wallet);
  const fixture = rpcFixture((call) =>
    call.method === "getAccountInfo" && call.params[0] !== DEVNET_USDC_MINT
      ? { context: { slot: 125 }, value }
      : undefined,
  );
  const gateway = context(fixture);
  const { ata } = await gateway.tokenAddress(wallet);
  const result = await gateway.inspectWallet(wallet);
  assert.deepEqual(result, {
    walletAddress: wallet,
    tokenAccountAddress: ata,
    exists: true,
    amountAtomic: 1000000n,
    slot: 125n,
  });
  assert.deepEqual(fixture.calls[2].params, [ata, { encoding: "base64", minContextSlot: 123n }]);
  value = null;
  assert.deepEqual(await gateway.inspectWallet(wallet), {
    walletAddress: wallet,
    tokenAccountAddress: ata,
    exists: false,
    amountAtomic: 0n,
    slot: 125n,
  });
  assert.ok(
    fixture.calls.every((call) => !["sendTransaction", "requestAirdrop"].includes(call.method)),
  );
});

test("token reads fail closed on mismatched mint/wallet/program, frozen account, malformed encoding, overflow and stale slot", async () => {
  for (const value of [
    tokenAccount(wallet, { mint: address(wallet) }),
    tokenAccount(foreignWallet),
    { ...tokenAccount(wallet), owner: wallet },
    tokenAccount(wallet, { state: AccountState.Frozen }),
    tokenAccount(wallet, { state: AccountState.Uninitialized }),
    tokenAccount(wallet, { amount: 9223372036854775808n }),
    { ...tokenAccount(wallet), executable: true },
    { ...tokenAccount(wallet), data: ["", "base64"] },
  ]) {
    const fixture = rpcFixture((call) =>
      call.method === "getAccountInfo" && call.params[0] !== DEVNET_USDC_MINT
        ? { context: { slot: 125 }, value }
        : undefined,
    );
    await assert.rejects(context(fixture).inspectWallet(wallet), { code: "INVALID_TOKEN_ACCOUNT" });
  }
  const stale = rpcFixture((call) =>
    call.method === "getAccountInfo" && call.params[0] !== DEVNET_USDC_MINT
      ? { context: { slot: 122 }, value: null }
      : undefined,
  );
  await assert.rejects(context(stale).inspectWallet(wallet), { code: "INVALID_RPC_RESPONSE" });
});

test("fee payer SOL covers RPC message fee plus rent for each missing ATA, without airdrop or fabricated funds", async () => {
  let lamports = 4083560;
  const fixture = rpcFixture((call) =>
    call.method === "getAccountInfo" && call.params[0] === wallet
      ? { context: { slot: 123 }, value: encodedAccount(new Uint8Array(), wallet, lamports) }
      : undefined,
  );
  const gateway = context(fixture);
  assert.deepEqual(await gateway.verifyFeePayer(wallet, 5000n, 2), {
    feePayerAddress: wallet,
    feePayerLamports: 4083560n,
    requiredFeeLamports: 4083560n,
  });
  lamports--;
  await assert.rejects(gateway.verifyFeePayer(wallet, 5000n, 2), {
    statusCode: 409,
    code: "INSUFFICIENT_SOL",
  });
  assert.ok(
    fixture.calls.some(
      (call) => call.method === "getMinimumBalanceForRentExemption" && call.params[0] === 165n,
    ),
  );
  assert.ok(
    fixture.calls.every((call) => !["sendTransaction", "requestAirdrop"].includes(call.method)),
  );
  const missing = rpcFixture((call) =>
    call.method === "getAccountInfo" && call.params[0] === wallet
      ? { context: { slot: 123 }, value: null }
      : undefined,
  );
  await assert.rejects(context(missing).verifyFeePayer(wallet, 5000n, 0), {
    code: "INSUFFICIENT_SOL",
  });
  const wrongOwner = rpcFixture((call) =>
    call.method === "getAccountInfo" && call.params[0] === wallet
      ? { context: { slot: 123 }, value: tokenAccount(wallet) }
      : undefined,
  );
  await assert.rejects(context(wrongOwner).verifyFeePayer(wallet, 5000n, 0), {
    code: "INVALID_FEE_PAYER",
  });
  await assert.rejects(gateway.verifyFeePayer(wallet, 0n, 0), { code: "INVALID_NETWORK_FEE" });
});

test("RPC network errors are sanitized, and deadlines cancel the awaited SDK operation", async () => {
  const failure = rpcFixture(() => {
    throw new Error("secret-rpc-url?api-key=sentinel");
  });
  await assert.rejects(context(failure).verify(), (error) => {
    assert.equal((error as { code: string }).code, "SOLANA_RPC_UNAVAILABLE");
    assert.ok(!String(error).includes("sentinel"));
    return true;
  });
  let aborted = false;
  const slow = rpcFixture(
    ({ signal }) =>
      new Promise((_resolve, reject) => {
        signal!.addEventListener(
          "abort",
          () => {
            aborted = true;
            reject(new Error("cancelled"));
          },
          { once: true },
        );
      }),
  );
  const gateway = createSolanaContext({ ...testEnvironment, SOLANA_RPC_TIMEOUT_MS: 100 }, slow);
  await assert.rejects(gateway.verify(), { statusCode: 504, code: "SOLANA_RPC_TIMEOUT" });
  assert.ok(aborted);
  assert.equal(slow.calls.length, 1);
  await assert.rejects(gateway.verify(AbortSignal.abort()), { code: "SOLANA_RPC_TIMEOUT" });
  assert.equal(slow.calls.length, 1);
});
