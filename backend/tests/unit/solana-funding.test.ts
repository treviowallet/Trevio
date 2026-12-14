import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, writeFile, readFile, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import {
  generateKeyPairSigner,
  getTransactionDecoder,
  getCompiledTransactionMessageDecoder,
  verifySignature,
  getPublicKeyFromAddress,
} from "@solana/kit";
import {
  createProtectedWallet,
  fundingSecretContext,
  treasurySecretContext,
  withFundingSigner,
} from "../../src/modules/treasuries/signers.js";
import { createFileFundingSignerSource } from "../../src/gateways/funding-signer-source.js";
import { createSolanaFundingGateway } from "../../src/gateways/solana/funding.js";
import { createSolanaContext } from "../../src/gateways/solana/rpc.js";
import { ApiError } from "../../src/plugins/errors.js";
import { rpcFixture, encodedAccount, tokenAccount } from "../support/solana.js";
import { testEnvironment, testEnvironmentInput } from "../support/environment.js";

async function location(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(join(tmpdir(), "trevio-funding-"));
  const file = join(directory, "funding.json");
  t.after(async () => {
    await rm(file, { force: true });
    await rmdir(directory);
  });
  return file;
}

test("sandbox preparation uses only configured funding authority, pays recipient ATA rent and never sends", async (t) => {
  const file = await location(t),
    env = { ...testEnvironment, SANDBOX_FUNDING_SIGNER_FILE: file };
  const funding = await createProtectedWallet(
    env.TREASURY_KEY_ENCRYPTION_KEY,
    fundingSecretContext(env.SANDBOX_FUNDING_SIGNER_REFERENCE),
  );
  await writeFile(
    file,
    JSON.stringify({ reference: env.SANDBOX_FUNDING_SIGNER_REFERENCE, ...funding }),
  );
  const source = createFileFundingSignerSource(env),
    recipient = await generateKeyPairSigner();
  const addresses = createSolanaContext(env),
    fundAta = await addresses.tokenAddress(funding.walletAddress),
    destAta = await addresses.tokenAddress(recipient.address);
  const fixture = rpcFixture((c) => {
    if (c.method === "getAccountInfo" && c.params[0] === funding.walletAddress)
      return {
        context: { slot: 125 },
        value: encodedAccount(new Uint8Array(), "11111111111111111111111111111111", 10000000),
      };
    if (c.method === "getAccountInfo" && c.params[0] === fundAta.ata)
      return { context: { slot: 125 }, value: tokenAccount(funding.walletAddress) };
    if (c.method === "getAccountInfo" && c.params[0] === destAta.ata)
      return { context: { slot: 125 }, value: null };
    if (c.method === "getLatestBlockhash")
      return {
        context: { slot: 125 },
        value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 200 },
      };
    if (c.method === "getFeeForMessage") return { context: { slot: 125 }, value: 5000 };
    return undefined;
  });
  const gateway = createSolanaFundingGateway(env, source, createSolanaContext(env, fixture)),
    signal = new AbortController().signal;
  const input = {
    network: "devnet" as const,
    tokenMint: env.USDC_MINT,
    sourceWalletAddress: funding.walletAddress,
    destinationWalletAddress: recipient.address,
    amountAtomic: 1n,
  };
  const prepared = await withFundingSigner(env, source, (signer) =>
    gateway.prepareTransfer(input, signer, signal),
  );
  const transaction = getTransactionDecoder().decode(
      Buffer.from(prepared.signedTransaction, "base64"),
    ),
    message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
  assert.equal(message.version, 0);
  if (message.version !== 0) throw new Error();
  assert.equal(message.header.numSignerAccounts, 1);
  assert.equal(message.staticAccounts[0], funding.walletAddress);
  assert.deepEqual(Object.keys(transaction.signatures), [funding.walletAddress]);
  assert.ok(
    await verifySignature(
      await getPublicKeyFromAddress(fundAta.wallet),
      transaction.signatures[fundAta.wallet]!,
      transaction.messageBytes,
    ),
  );
  assert.equal(fixture.calls.filter((c) => c.method === "sendTransaction").length, 0);
  await assert.rejects(
    gateway.prepareTransfer(
      { ...input, sourceWalletAddress: recipient.address },
      recipient,
      signal,
    ),
    ApiError,
  );
  await withFundingSigner(env, source, async (signer) => {
    await assert.rejects(
      gateway.prepareTransfer(
        { ...input, destinationWalletAddress: funding.walletAddress },
        signer,
        signal,
      ),
      ApiError,
    );
  });
});

test("funding source fails closed for absent file, wrong reference, corrupted data and Treasury-purpose ciphertext", async (t) => {
  const file = await location(t),
    env = { ...testEnvironment, SANDBOX_FUNDING_SIGNER_FILE: file },
    source = createFileFundingSignerSource(env);
  assert.equal(await source.load(env.SANDBOX_FUNDING_SIGNER_REFERENCE), null);
  await assert.rejects(
    withFundingSigner(env, source, async () => undefined),
    ApiError,
  );
  await writeFile(file, "invalid");
  assert.equal(await source.load(env.SANDBOX_FUNDING_SIGNER_REFERENCE), null);
  const treasury = await createProtectedWallet(
    env.TREASURY_KEY_ENCRYPTION_KEY,
    treasurySecretContext("company", "treasury", "reference"),
  );
  await writeFile(
    file,
    JSON.stringify({ reference: env.SANDBOX_FUNDING_SIGNER_REFERENCE, ...treasury }),
  );
  assert.equal(await source.load("different-reference"), null);
  await assert.rejects(
    withFundingSigner(env, source, async () => undefined),
    ApiError,
  );
});

test("development funding setup creates encrypted file once, prints only public address and refuses rotating existing keys", async (t) => {
  const file = await location(t);
  async function run() {
    return new Promise<{ code: number | null; out: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "scripts/create-funding-signer.mjs"],
        {
          env: {
            ...process.env,
            ...testEnvironmentInput,
            NODE_ENV: "development",
            SANDBOX_FUNDING_SIGNER_FILE: file,
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let out = "";
      child.stdout.on("data", (b) => {
        out += b;
      });
      child.on("error", reject);
      child.on("exit", (code) => resolve({ code, out }));
    });
  }
  const first = await run();
  assert.equal(first.code, 0);
  assert.deepEqual(Object.keys(JSON.parse(first.out)).sort(), ["status", "walletAddress"]);
  const saved = await readFile(file, "utf8"),
    second = await run();
  assert.equal(second.code, 0);
  assert.equal(second.out, first.out);
  assert.equal(await readFile(file, "utf8"), saved);
  const record = JSON.parse(saved);
  assert.equal(record.encryptedEnvelope.version, 1);
  assert.ok(record.encryptedEnvelope.ciphertext);
  await writeFile(file, "corrupted");
  const refused = await run();
  assert.equal(refused.code, 1);
  assert.equal(refused.out, "");
  assert.equal(await readFile(file, "utf8"), "corrupted");
});
