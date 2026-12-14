import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync } from "node:crypto";
import {
  generateKeyPairSigner,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  getPublicKeyFromAddress,
  verifySignature,
} from "@solana/kit";
import {
  TOKEN_PROGRAM_ADDRESS,
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  getTransferCheckedInstructionDataDecoder,
} from "@solana-program/token";
import type { BlockchainTransaction } from "../../src/generated/prisma/client.js";
import { ApiError } from "../../src/plugins/errors.js";
import { createSolanaPaymentGateway } from "../../src/gateways/solana/payments.js";
import { createSolanaContext } from "../../src/gateways/solana/rpc.js";
import { encodedAccount, rpcFixture, tokenAccount } from "../support/solana.js";
import { testEnvironment } from "../support/environment.js";
import type { Environment } from "../../src/config/env.js";
import {
  MAINNET_USDC_MINT,
  SOLANA_NETWORKS,
  type SolanaNetwork,
} from "../../src/config/solana-network.js";
import { mintAccount } from "../support/solana.js";
import { address } from "@solana/kit";
import { createPrivyTransactionProofSigner } from "../../src/gateways/privy-transaction-proof.js";
import { transactionProvider } from "../support/privy-transaction.js";

async function setup(
  options: {
    destinationExists?: boolean;
    sol?: number;
    usdc?: bigint;
    network?: SolanaNetwork;
    remoteProof?: boolean;
  } = {},
) {
  const env: Environment =
    options.network === "mainnet"
      ? {
          ...testEnvironment,
          SOLANA_NETWORK: "mainnet" as const,
          USDC_MINT: MAINNET_USDC_MINT,
          PIX_MODE: "disabled" as const,
        }
      : testEnvironment;
  const signer = await generateKeyPairSigner(),
    recipient = await generateKeyPairSigner();
  const addresses = createSolanaContext(env);
  const source = await addresses.tokenAddress(signer.address),
    destination = await addresses.tokenAddress(recipient.address);
  let outcome: unknown = null;
  let height = 1000,
    valid = true,
    archive = 10,
    rpcError = false,
    transaction: unknown = null;
  let historySlot = 125;
  const fixture = rpcFixture((call) => {
    if (rpcError) throw new Error("sensitive-provider-details");
    if (call.method === "getGenesisHash") return SOLANA_NETWORKS[env.SOLANA_NETWORK].genesis;
    if (call.method === "getAccountInfo" && call.params[0] === env.USDC_MINT)
      return { context: { slot: 123 }, value: mintAccount() };
    if (call.method === "getAccountInfo") {
      if (call.params[0] === signer.address)
        return {
          context: { slot: 125 },
          value: encodedAccount(
            new Uint8Array(),
            "11111111111111111111111111111111",
            options.sol ?? 10000000,
          ),
        };
      if (call.params[0] === source.ata)
        return {
          context: { slot: 125 },
          value: tokenAccount(signer.address, {
            mint: address(env.USDC_MINT),
            amount: options.usdc ?? 1000000n,
          }),
        };
      if (call.params[0] === destination.ata)
        return {
          context: { slot: 125 },
          value: options.destinationExists
            ? tokenAccount(recipient.address, { mint: address(env.USDC_MINT) })
            : null,
        };
    }
    if (call.method === "getLatestBlockhash")
      return {
        context: { slot: 125 },
        value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1100 },
      };
    if (call.method === "getFeeForMessage") return { context: { slot: 125 }, value: 5000 };
    if (call.method === "sendTransaction") return attempt.signature;
    if (call.method === "getSignatureStatuses")
      return { context: { slot: historySlot }, value: [outcome] };
    if (call.method === "getBlockTime") return 1700000000;
    if (call.method === "getBlockHeight") return height;
    if (call.method === "isBlockhashValid") return { context: { slot: 125 }, value: valid };
    if (call.method === "getFirstAvailableBlock" || call.method === "minimumLedgerSlot")
      return archive;
    if (call.method === "getTransaction") return transaction;
    return undefined;
  });
  const gateway = createSolanaPaymentGateway(env, createSolanaContext(env, fixture));
  const input = {
    network: env.SOLANA_NETWORK,
    tokenMint: env.USDC_MINT,
    sourceWalletAddress: signer.address,
    destinationWalletAddress: recipient.address,
    amountAtomic: 1n,
  };
  const signal = new AbortController().signal;
  const provider = options.remoteProof ? transactionProvider(signer) : undefined;
  const signingAdapter = provider
    ? createPrivyTransactionProofSigner(
        { ...env, PRIVY_APP_ID: "proof-app", PRIVY_APP_SECRET: "proof-secret" },
        { id: "proof-wallet-0001", address: signer.address },
        generateKeyPairSync("ec", { namedCurve: "prime256v1" })
          .privateKey.export({ type: "pkcs8", format: "pem" })
          .toString(),
        provider.transport,
      )
    : signer;
  const prepared = await gateway.prepareTransfer(input, signingAdapter, signal);
  // Only the gateway-consumed Prisma fields are needed in this unit contract fixture.
  const attempt = prepared as BlockchainTransaction;
  return {
    gateway,
    fixture,
    signer,
    recipient,
    input,
    signal,
    prepared,
    provider,
    attempt,
    state(value: {
      outcome?: unknown;
      height?: number;
      valid?: boolean;
      archive?: number;
      rpcError?: boolean;
      transaction?: unknown;
      historySlot?: number;
    }) {
      if ("outcome" in value) outcome = value.outcome;
      if (value.height !== undefined) height = value.height;
      if (value.valid !== undefined) valid = value.valid;
      if (value.archive !== undefined) archive = value.archive;
      if (value.rpcError !== undefined) rpcError = value.rpcError;
      if ("transaction" in value) transaction = value.transaction;
      if (value.historySlot !== undefined) historySlot = value.historySlot;
    },
  };
}

test("existing payment gateway prepares remote-signed USDC with optional ATA and never broadcasts", async () => {
  for (const destinationExists of [false, true]) {
    const f = await setup({ remoteProof: true, destinationExists });
    const transaction = getTransactionDecoder().decode(
      Buffer.from(f.prepared.signedTransaction, "base64"),
    );
    const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
    assert.equal(message.version, 0);
    if (message.version !== 0) throw new Error();
    assert.equal(message.staticAccounts[0], f.signer.address);
    assert.equal(message.instructions.length, destinationExists ? 1 : 2);
    const transfer = message.instructions[message.instructions.length - 1];
    assert.equal(message.staticAccounts[transfer.programAddressIndex], TOKEN_PROGRAM_ADDRESS);
    const data = getTransferCheckedInstructionDataDecoder().decode(transfer.data!);
    assert.equal(data.amount, 1n);
    assert.equal(data.decimals, 6);
    assert(
      await verifySignature(
        await getPublicKeyFromAddress(f.signer.address),
        transaction.signatures[f.signer.address]!,
        transaction.messageBytes,
      ),
    );
    assert.equal(f.provider!.calls.length, 1);
    assert.equal(f.fixture.calls.filter((call) => call.method === "sendTransaction").length, 0);
  }
});

test("mainnet gateway prepares native USDC with own fee payer and rejects a historical Devnet attempt without broadcast", async () => {
  const f = await setup({ network: "mainnet" });
  assert.equal(f.prepared.network, "mainnet");
  assert.equal(f.prepared.tokenMint, MAINNET_USDC_MINT);
  const message = getCompiledTransactionMessageDecoder().decode(
    getTransactionDecoder().decode(Buffer.from(f.prepared.signedTransaction, "base64"))
      .messageBytes,
  );
  assert.equal(message.staticAccounts[0], f.signer.address);
  assert.equal(f.fixture.calls.filter((call) => call.method === "sendTransaction").length, 0);
  await assert.rejects(f.gateway.broadcast({ ...f.attempt, network: "devnet" }, f.signal), {
    code: "INVALID_PREPARED_TRANSFER",
  });
  assert.equal(f.fixture.calls.filter((call) => call.method === "sendTransaction").length, 0);
  for (const options of [{ sol: 0 }, { usdc: 0n }])
    await assert.rejects(setup({ network: "mainnet", ...options }), {
      code: options.sol === 0 ? "INSUFFICIENT_SOL" : "INSUFFICIENT_USDC",
    });
});

test("prepare signs exact 0.000001 USDC transfer plus recipient ATA with no network submission", async () => {
  const f = await setup();
  const transaction = getTransactionDecoder().decode(
    Buffer.from(f.prepared.signedTransaction, "base64"),
  );
  const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
  assert.equal(message.version, 0);
  if (message.version !== 0) throw new Error();
  assert.equal(message.staticAccounts[0], f.signer.address);
  assert.equal(message.header.numSignerAccounts, 1);
  assert.equal(message.instructions.length, 2);
  assert.equal(
    message.staticAccounts[message.instructions[0].programAddressIndex],
    ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  );
  assert.equal(
    message.staticAccounts[message.instructions[1].programAddressIndex],
    TOKEN_PROGRAM_ADDRESS,
  );
  assert.deepEqual(
    getTransferCheckedInstructionDataDecoder().decode(message.instructions[1].data!),
    { discriminator: 12, amount: 1n, decimals: 6 },
  );
  assert.ok(
    await verifySignature(
      await getPublicKeyFromAddress(f.signer.address),
      transaction.signatures[f.signer.address]!,
      transaction.messageBytes,
    ),
  );
  assert.equal(f.prepared.instructionIndex, 1);
  assert.equal(f.prepared.lastValidBlockHeight, 1100n);
  assert.equal(f.fixture.calls.filter((c) => c.method === "sendTransaction").length, 0);
  await f.gateway.broadcast(f.attempt, f.signal);
  await f.gateway.broadcast(f.attempt, f.signal);
  const sends = f.fixture.calls.filter((c) => c.method === "sendTransaction");
  assert.equal(sends.length, 2);
  assert.equal(sends[0].params[0], f.prepared.signedTransaction);
  assert.deepEqual(sends[0].params, sends[1].params);
});

test("existing destination ATA needs only transfer, keeps bigint balance and finalized slot", async () => {
  const f = await setup({ destinationExists: true, usdc: 9007199254740993n });
  assert.equal(f.prepared.instructionIndex, 0);
  await f.gateway.broadcast(f.attempt, f.signal);
  const balance = await f.gateway.getUsdcBalance(f.signer.address, f.signal);
  assert.equal(balance.amountAtomic, 9007199254740993n);
  assert.equal(balance.slot, 125n);
  assert.equal(balance.commitment, "finalized");
});

test("insufficient USDC/SOL, wrong signer, self transfer and aborted preparation never send", async () => {
  const f = await setup();
  for (const input of [
    { ...f.input, sourceWalletAddress: f.recipient.address },
    { ...f.input, destinationWalletAddress: f.signer.address },
    { ...f.input, amountAtomic: 1000001n },
  ])
    await assert.rejects(f.gateway.prepareTransfer(input, f.signer, f.signal), ApiError);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(f.gateway.prepareTransfer(f.input, f.signer, controller.signal), ApiError);
  // Build a separate fee fixture so preparation fails before the signer is called.
  const fixture = rpcFixture((c) =>
    c.method === "getAccountInfo" && c.params[0] === f.signer.address
      ? {
          context: { slot: 125 },
          value: encodedAccount(new Uint8Array(), "11111111111111111111111111111111", 0),
        }
      : c.method === "getAccountInfo" && c.params[0] !== testEnvironment.USDC_MINT
        ? {
            context: { slot: 125 },
            value: tokenAccount(
              c.params[0] === f.prepared.sourceTokenAccountAddress
                ? f.signer.address
                : f.recipient.address,
            ),
          }
        : c.method === "getLatestBlockhash"
          ? {
              context: { slot: 125 },
              value: { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1100 },
            }
          : c.method === "getFeeForMessage"
            ? { context: { slot: 125 }, value: 5000 }
            : undefined,
  );
  const gateway = createSolanaPaymentGateway(
    testEnvironment,
    createSolanaContext(testEnvironment, fixture),
  );
  let signs = 0;
  await assert.rejects(
    gateway.prepareTransfer(
      f.input,
      {
        address: f.signer.address,
        signMessages: f.signer.signMessages,
        signTransactions: async () => {
          signs++;
          throw new Error("Must not sign");
        },
      },
      f.signal,
    ),
    (error: unknown) => error instanceof ApiError && error.code === "INSUFFICIENT_SOL",
  );
  assert.equal(signs, 0);
  assert.equal(fixture.calls.filter((c) => c.method === "sendTransaction").length, 0);
  assert.equal(f.fixture.calls.filter((c) => c.method === "sendTransaction").length, 0);
});

test("broadcast rejects modified financial metadata and corrupt signatures without sending", async () => {
  const f = await setup();
  for (const change of [
    { amountAtomic: 2n },
    { destinationWalletAddress: f.signer.address },
    { instructionIndex: 0 },
    { recentBlockhash: f.recipient.address },
  ])
    await assert.rejects(f.gateway.broadcast({ ...f.attempt, ...change }, f.signal), ApiError);
  const bytes = Buffer.from(f.prepared.signedTransaction, "base64");
  bytes[1] ^= 1;
  await assert.rejects(
    f.gateway.broadcast({ ...f.attempt, signedTransaction: bytes.toString("base64") }, f.signal),
    ApiError,
  );
  assert.equal(f.fixture.calls.filter((c) => c.method === "sendTransaction").length, 0);
});

test("only finalized history establishes success or onchain failure, even past blockhash expiry", async () => {
  const f = await setup();
  f.state({
    height: 1200,
    valid: false,
    outcome: {
      slot: 124,
      confirmationStatus: "confirmed",
      confirmations: 1,
      err: { InstructionError: [0, "InvalidArgument"] },
    },
  });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), { status: "PENDING" });
  f.state({
    outcome: { slot: 124, confirmationStatus: "finalized", confirmations: null, err: null },
  });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), {
    status: "FINALIZED",
    slot: 124n,
    finalizedAt: new Date(1700000000000),
  });
  f.state({
    outcome: {
      slot: 124,
      confirmationStatus: "finalized",
      confirmations: null,
      err: { InstructionError: [0, "InvalidArgument"] },
    },
  });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), {
    status: "FAILED",
    failureCode: "ONCHAIN_ERROR",
  });
  assert.ok(
    f.fixture.calls
      .filter((c) => c.method === "getSignatureStatuses")
      .every(
        (c) => (c.params[1] as { searchTransactionHistory: boolean }).searchTransactionHistory,
      ),
  );
});

test("cache absence and pruned history preserve UNKNOWN; full history required for proven expiration", async () => {
  const f = await setup();
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), { status: "PENDING" });
  f.state({ height: 1200, valid: false });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), { status: "UNKNOWN" });
  f.state({ archive: 0, transaction: { slot: 124 } });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), { status: "UNKNOWN" });
  f.state({ transaction: null });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), {
    status: "EXPIRED",
    historicalSearch: true,
    signatureAbsent: true,
    finalizedBlockHeight: 1200n,
  });
});

test("a signature-status context ahead of finality does not prevent the first broadcast", async () => {
  const f = await setup({ destinationExists: true });
  f.state({ historySlot: 160 });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), { status: "PENDING" });
  for (const call of f.fixture.calls.filter((c) =>
    ["getBlockHeight", "isBlockhashValid"].includes(c.method),
  )) {
    const config = call.params.at(-1) as { commitment: string; minContextSlot: bigint };
    // Kit omits finalized when it is the configured default commitment.
    assert.equal(config.commitment ?? "finalized", "finalized");
    assert(config.minContextSlot <= 125n);
  }
  await f.gateway.broadcast(f.attempt, f.signal);
  assert.equal(f.fixture.calls.filter((c) => c.method === "sendTransaction").length, 1);
});

test("RPC failure and cancellation return UNKNOWN without new signature or leaked provider details", async () => {
  const f = await setup();
  f.state({ rpcError: true });
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, f.signal), { status: "UNKNOWN" });
  const controller = new AbortController();
  controller.abort();
  assert.deepEqual(await f.gateway.getTransferStatus(f.attempt, controller.signal), {
    status: "UNKNOWN",
  });
  assert.equal(f.fixture.calls.filter((c) => c.method === "sendTransaction").length, 0);
});
