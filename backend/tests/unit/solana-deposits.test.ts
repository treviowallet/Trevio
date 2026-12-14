import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSigner, getBase58Decoder } from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { createSolanaDepositScanner } from "../../src/gateways/solana/deposits.js";
import { createSolanaContext } from "../../src/gateways/solana/rpc.js";
import { ApiError } from "../../src/plugins/errors.js";
import { rpcFixture } from "../support/solana.js";
import { testEnvironment } from "../support/environment.js";

const sig = (value: number) => getBase58Decoder().decode(new Uint8Array(64).fill(value));
async function fixture() {
  const source = await generateKeyPairSigner(),
    a = await generateKeyPairSigner(),
    b = await generateKeyPairSigner();
  const context = createSolanaContext(testEnvironment),
    src = await context.tokenAddress(source.address),
    ataA = await context.tokenAddress(a.address),
    ataB = await context.tokenAddress(b.address);
  const transfer = (destination: string, amount = "1") => ({
    programId: TOKEN_PROGRAM_ADDRESS,
    parsed: {
      type: "transferChecked",
      info: {
        source: src.ata,
        destination,
        mint: testEnvironment.USDC_MINT,
        tokenAmount: { amount, decimals: 6 },
      },
    },
  });
  const transaction = {
    slot: 125,
    blockTime: 1700000000,
    meta: {
      err: null,
      preTokenBalances: [
        { accountIndex: 0, mint: testEnvironment.USDC_MINT, owner: source.address },
      ],
      postTokenBalances: [
        { accountIndex: 0, mint: testEnvironment.USDC_MINT, owner: source.address },
        { accountIndex: 1, mint: testEnvironment.USDC_MINT, owner: a.address },
        { accountIndex: 2, mint: testEnvironment.USDC_MINT, owner: b.address },
      ],
      innerInstructions: [{ index: 0, instructions: [transfer(ataA.ata, "30")] }],
    },
    transaction: {
      signatures: [sig(1)],
      message: {
        accountKeys: [src.ata, ataA.ata, ataB.ata].map((pubkey) => ({ pubkey })),
        instructions: [
          { programId: "11111111111111111111111111111111" },
          transfer(ataA.ata, "10"),
          transfer(ataB.ata, "20"),
        ],
      },
    },
  };
  let signatures = [{ signature: sig(1), slot: 125, err: null, confirmationStatus: "finalized" }];
  let current: unknown = transaction;
  const rpc = rpcFixture((c) =>
    c.method === "getSignaturesForAddress"
      ? signatures
      : c.method === "getTransaction"
        ? current
        : undefined,
  );
  const scanner = createSolanaDepositScanner(
      testEnvironment,
      createSolanaContext(testEnvironment, rpc),
    ),
    signal = new AbortController().signal;
  return {
    source,
    a,
    b,
    src,
    ataA,
    ataB,
    transaction,
    scanner,
    rpc,
    signal,
    transfer,
    setTransaction: (value: unknown) => {
      current = value;
    },
    setSignatures: (value: typeof signatures) => {
      signatures = value;
    },
  };
}

test("scanner preserves top-level and inner instruction indices across two Treasury filters and separate deposits", async () => {
  const f = await fixture();
  const a = await f.scanner.scan(f.a.address, null, f.signal),
    b = await f.scanner.scan(f.b.address, null, f.signal);
  assert.deepEqual(
    a.deposits.map((d) => [d.instructionIndex, d.amountAtomic]),
    [
      [1, 10n],
      [3, 30n],
    ],
  );
  assert.deepEqual(
    b.deposits.map((d) => [d.instructionIndex, d.amountAtomic]),
    [[2, 20n]],
  );
  assert.ok(
    a.deposits.every(
      (d) =>
        d.sourceWalletAddress === f.source.address &&
        d.destinationWalletAddress === f.a.address &&
        d.slot === 125n,
    ),
  );
  assert.deepEqual(JSON.parse(a.nextCheckpoint), {
    version: 1,
    watermark: sig(1),
    head: null,
    before: null,
  });
  assert.ok(
    f.rpc.calls
      .filter((c) => c.method === "getTransaction")
      .every((c) => (c.params[1] as { encoding: string }).encoding === "jsonParsed"),
  );
});

test("checkpoint paginates an initial backlog without skipping older signatures or new arrivals", async () => {
  const f = await fixture();
  f.transaction.transaction.message.instructions = [];
  f.transaction.meta.innerInstructions = [];
  const rpc = rpcFixture((c) => {
    if (c.method === "getSignaturesForAddress") {
      const cfg = c.params[1] as { before?: string; until?: string };
      const values = cfg.before ? [6, 7] : cfg.until ? [8] : [1, 2, 3, 4, 5];
      return values.map((v) => ({
        signature: sig(v),
        slot: 125,
        err: null,
        confirmationStatus: "finalized",
      }));
    }
    if (c.method === "getTransaction")
      return {
        ...f.transaction,
        transaction: { ...f.transaction.transaction, signatures: [c.params[0]] },
      };
    return undefined;
  });
  const scanner = createSolanaDepositScanner(
    testEnvironment,
    createSolanaContext(testEnvironment, rpc),
  );
  const first = await scanner.scan(f.a.address, null, f.signal);
  assert.deepEqual(JSON.parse(first.nextCheckpoint), {
    version: 1,
    watermark: null,
    head: sig(1),
    before: sig(5),
  });
  const second = await scanner.scan(f.a.address, first.nextCheckpoint, f.signal);
  assert.deepEqual(JSON.parse(second.nextCheckpoint), {
    version: 1,
    watermark: sig(1),
    head: null,
    before: null,
  });
  const third = await scanner.scan(f.a.address, second.nextCheckpoint, f.signal);
  assert.equal(JSON.parse(third.nextCheckpoint).watermark, sig(8));
  const calls = rpc.calls.filter((c) => c.method === "getSignaturesForAddress");
  assert.equal((calls[1].params[1] as { before: string }).before, sig(5));
  assert.equal((calls[2].params[1] as { until: string }).until, sig(1));
});

test("missing history, unparsed SPL, wrong owner/decimals/mint and nonfinalized signatures cannot advance checkpoint", async () => {
  const f = await fixture();
  for (const raw of [null, { ...f.transaction, meta: null }, { ...f.transaction, slot: 124 }]) {
    f.setTransaction(raw);
    await assert.rejects(f.scanner.scan(f.a.address, null, f.signal), ApiError);
  }
  f.setTransaction(f.transaction);
  f.transaction.transaction.message.instructions[1] = { programId: TOKEN_PROGRAM_ADDRESS };
  await assert.rejects(f.scanner.scan(f.a.address, null, f.signal), ApiError);
  f.transaction.transaction.message.instructions[1] = f.transfer(f.ataA.ata);
  const transfer = f.transaction.transaction.message.instructions[1] as ReturnType<
    typeof f.transfer
  >;
  transfer.parsed.info.tokenAmount.decimals = 5;
  await assert.rejects(f.scanner.scan(f.a.address, null, f.signal), ApiError);
  transfer.parsed.info.tokenAmount.decimals = 6;
  f.transaction.meta.postTokenBalances[1].owner = f.b.address;
  await assert.rejects(f.scanner.scan(f.a.address, null, f.signal), ApiError);
  f.transaction.meta.postTokenBalances[1].owner = f.a.address;
  f.setSignatures([{ signature: sig(1), slot: 125, err: null, confirmationStatus: "confirmed" }]);
  await assert.rejects(f.scanner.scan(f.a.address, null, f.signal), ApiError);
});

test("unchecked transfers and mint inflows retain exact bigint amounts and mint authority provenance", async () => {
  const f = await fixture();
  f.setTransaction({
    ...f.transaction,
    meta: { ...f.transaction.meta, innerInstructions: [] },
    transaction: {
      ...f.transaction.transaction,
      message: {
        ...f.transaction.transaction.message,
        instructions: [
          {
            programId: TOKEN_PROGRAM_ADDRESS,
            parsed: {
              type: "transfer",
              info: { source: f.src.ata, destination: f.ataA.ata, amount: "9007199254740993" },
            },
          },
          {
            programId: TOKEN_PROGRAM_ADDRESS,
            parsed: {
              type: "mintToChecked",
              info: {
                mint: testEnvironment.USDC_MINT,
                account: f.ataA.ata,
                mintAuthority: f.source.address,
                tokenAmount: { amount: "1", decimals: 6 },
              },
            },
          },
        ],
      },
    },
  });
  const result = await f.scanner.scan(f.a.address, null, f.signal);
  assert.equal(result.deposits[0].amountAtomic, 9007199254740993n);
  assert.equal(result.deposits[1].sourceTokenAccountAddress, null);
  assert.equal(result.deposits[1].sourceWalletAddress, f.source.address);
});
