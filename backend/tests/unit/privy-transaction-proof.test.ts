import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import {
  appendTransactionMessageInstructions,
  assertIsTransactionWithinSizeLimit,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  generateKeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  getPublicKeyFromAddress,
  verifySignature,
} from "@solana/kit";
import { getTransferSolInstruction } from "@solana-program/system";
import { createPrivyTransactionProofSigner } from "../../src/gateways/privy-transaction-proof.js";
import { transactionProvider } from "../support/privy-transaction.js";
import { testEnvironment } from "../support/environment.js";

const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const env = {
  ...testEnvironment,
  PRIVY_APP_ID: "proof-app",
  PRIVY_APP_SECRET: "proof-secret",
  PRIVY_REQUEST_TIMEOUT_MS: 5000,
};
async function setup(timeoutMs = env.PRIVY_REQUEST_TIMEOUT_MS) {
  const owner = await generateKeyPairSigner(),
    recipient = await generateKeyPairSigner();
  const transaction = compileTransaction(
    pipe(
      createTransactionMessage({ version: 0 }),
      (message) => setTransactionMessageFeePayerSigner(owner, message),
      (message) =>
        setTransactionMessageLifetimeUsingBlockhash(
          { blockhash: blockhash("11111111111111111111111111111111"), lastValidBlockHeight: 100n },
          message,
        ),
      (message) =>
        appendTransactionMessageInstructions(
          [
            getTransferSolInstruction({
              source: owner,
              destination: recipient.address,
              amount: 1n,
            }),
          ],
          message,
        ),
    ),
  );
  assertIsTransactionWithinSizeLimit(transaction);
  const provider = transactionProvider(owner);
  const signer = createPrivyTransactionProofSigner(
    { ...env, PRIVY_REQUEST_TIMEOUT_MS: timeoutMs },
    { id: "proof-wallet-0001", address: owner.address },
    key,
    provider.transport,
  );
  return { owner, recipient, transaction, provider, signer };
}

test("remote sign-only implements ServerSigner, verifies exact message and Ed25519 without broadcast", async () => {
  const f = await setup();
  const [signatures] = await f.signer.signTransactions([f.transaction]);
  assert(
    await verifySignature(
      await getPublicKeyFromAddress(f.owner.address),
      signatures[f.owner.address],
      f.transaction.messageBytes,
    ),
  );
  assert.equal(f.transaction.signatures[f.owner.address], null);
  assert.equal(f.provider.calls.length, 1);
  assert(f.provider.calls[0].endsWith("/rpc"));
});

test("remote proof rejects changed message, corrupt signature, malformed encoding, errors and timeout", async () => {
  for (const mode of ["tamper", "corrupt", "base64", "error", "timeout"] as const) {
    const f = await setup(mode === "timeout" ? 50 : undefined);
    f.provider.setMode(mode);
    await assert.rejects(f.signer.signTransactions([f.transaction]), (error: unknown) => {
      assert(error instanceof Error);
      assert(!error.message.includes("secret-provider-sentinel"));
      return true;
    });
    assert.equal(f.provider.calls.length, 1);
  }
});

test("remote proof refuses wrong payer, cancellation, message signing and production/mainnet", async () => {
  const f = await setup();
  const wrong = createPrivyTransactionProofSigner(
    env,
    { id: "proof-wallet-0001", address: f.recipient.address },
    key,
    f.provider.transport,
  );
  await assert.rejects(wrong.signTransactions([f.transaction]));
  await assert.rejects(
    f.signer.signTransactions([f.transaction], { abortSignal: AbortSignal.abort() }),
  );
  await assert.rejects(f.signer.signMessages([]));
  for (const change of [
    { NODE_ENV: "production" as const },
    { SOLANA_NETWORK: "mainnet" as const },
  ])
    assert.throws(() =>
      createPrivyTransactionProofSigner(
        { ...env, ...change },
        { id: "proof-wallet-0001", address: f.owner.address },
        key,
        f.provider.transport,
      ),
    );
  assert.equal(f.provider.calls.length, 0);
});
