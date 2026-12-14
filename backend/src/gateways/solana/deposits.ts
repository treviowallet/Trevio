import { address, isSignature, signature } from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { DepositObservation } from "../../modules/transactions/repository.js";
import { ApiError } from "../../plugins/errors.js";
import { MAX_ATOMIC } from "../../utils/money.js";
import { createSolanaContext, type SolanaContext } from "./rpc.js";

const checkpointSchema = z.strictObject({
  version: z.literal(1),
  watermark: z.string().refine(isSignature).nullable(),
  head: z.string().refine(isSignature).nullable(),
  before: z.string().refine(isSignature).nullable(),
});
const fail = () =>
  new ApiError(502, "DEPOSIT_SCAN_UNAVAILABLE", "Finalized deposit history is unavailable");
function checkpoint(raw: string | null) {
  if (raw === null) return { version: 1 as const, watermark: null, head: null, before: null };
  if (isSignature(raw)) return { version: 1 as const, watermark: raw, head: null, before: null };
  try {
    return checkpointSchema.parse(JSON.parse(raw));
  } catch {
    throw fail();
  }
}
const instructionSchema = z.object({
  programId: z.string(),
  parsed: z.object({ type: z.string(), info: z.record(z.string(), z.unknown()) }).optional(),
});
const transactionSchema = z.object({
  slot: z.bigint().nonnegative().max(MAX_ATOMIC),
  blockTime: z.bigint().nonnegative().max(8640000000000n),
  meta: z.object({
    err: z.null(),
    preTokenBalances: z.array(
      z.object({
        accountIndex: z.number().int().nonnegative(),
        mint: z.string(),
        owner: z.string().optional(),
      }),
    ),
    postTokenBalances: z.array(
      z.object({
        accountIndex: z.number().int().nonnegative(),
        mint: z.string(),
        owner: z.string().optional(),
      }),
    ),
    innerInstructions: z
      .array(
        z.object({
          index: z.number().int().nonnegative(),
          instructions: z.array(instructionSchema),
        }),
      )
      .nullable(),
  }),
  transaction: z.object({
    signatures: z.array(z.string()),
    message: z.object({
      accountKeys: z.array(z.object({ pubkey: z.string() })),
      instructions: z.array(instructionSchema),
    }),
  }),
});
export interface DepositScanner {
  scan(
    walletAddress: string,
    rawCheckpoint: string | null,
    signal: AbortSignal,
  ): Promise<{ deposits: DepositObservation[]; nextCheckpoint: string }>;
}
export function createSolanaDepositScanner(
  env: Environment,
  context: SolanaContext = createSolanaContext(env),
): DepositScanner {
  return {
    scan(walletAddress, rawCheckpoint, signal) {
      return context.operation(async (current) => {
        await context.verifyEnvironment(current);
        const state = checkpoint(rawCheckpoint),
          { wallet, ata } = await context.tokenAddress(walletAddress);
        const limit = 5;
        const signatures = await context.rpc
          .getSignaturesForAddress(ata, {
            commitment: "finalized",
            limit,
            ...(state.watermark ? { until: signature(state.watermark) } : {}),
            ...(state.before ? { before: signature(state.before) } : {}),
          })
          .send({ abortSignal: current });
        if (signatures.length > limit) throw fail();
        const deposits: DepositObservation[] = [];
        for (const item of signatures) {
          if (
            item.confirmationStatus !== "finalized" ||
            typeof item.slot !== "bigint" ||
            item.slot < 0n ||
            !isSignature(item.signature)
          )
            throw fail();
          if (item.err !== null) continue; // Failed transactions have no token movements.
          const raw = await context.rpc
            .getTransaction(item.signature, {
              commitment: "finalized",
              encoding: "jsonParsed",
              maxSupportedTransactionVersion: 0,
            })
            .send({ abortSignal: current });
          const result = transactionSchema.safeParse(raw);
          // Missing/pruned metadata does not advance a checkpoint past unknown data.
          if (!result.success) throw fail();
          const tx = result.data;
          if (tx.slot !== item.slot || tx.transaction.signatures[0] !== item.signature)
            throw fail();
          const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey);
          const tokenBalances = [...tx.meta.preTokenBalances, ...tx.meta.postTokenBalances];
          // Top-level indices remain the same as persisted prepared transfers.
          // Inner instructions follow ALL top-level instructions in parent order.
          const inner = [...(tx.meta.innerInstructions ?? [])].sort((a, b) => a.index - b.index);
          if (
            new Set(inner.map((i) => i.index)).size !== inner.length ||
            inner.some((i) => i.index >= tx.transaction.message.instructions.length)
          )
            throw fail();
          const instructions = [
            ...tx.transaction.message.instructions,
            ...inner.flatMap((i) => i.instructions),
          ];
          if (instructions.length > 1000) throw fail();
          for (let index = 0; index < instructions.length; index++) {
            const instruction = instructions[index];
            if (instruction.programId !== TOKEN_PROGRAM_ADDRESS) continue;
            if (!instruction.parsed) throw fail();
            if (
              !["transfer", "transferChecked", "mintTo", "mintToChecked"].includes(
                instruction.parsed.type,
              )
            )
              continue;
            const info = instruction.parsed.info;
            const minting = instruction.parsed.type.startsWith("mintTo");
            if ((minting ? info.account : info.destination) !== ata) continue;
            if (!minting && info.source === ata) continue;
            if (!minting && typeof info.source !== "string") throw fail();
            const sourceAddress = minting ? null : address(info.source as string),
              sourceIndex = sourceAddress ? keys.indexOf(sourceAddress) : -1,
              destinationIndex = keys.indexOf(ata);
            const sourceOwners = tokenBalances
              .filter((b) => b.accountIndex === sourceIndex && b.mint === context.mint && b.owner)
              .map((b) => b.owner!);
            const destinationOwners = tokenBalances
              .filter(
                (b) => b.accountIndex === destinationIndex && b.mint === context.mint && b.owner,
              )
              .map((b) => b.owner!);
            if (
              (!minting && sourceIndex < 0) ||
              destinationIndex < 0 ||
              (!minting && (sourceOwners.length === 0 || new Set(sourceOwners).size !== 1)) ||
              destinationOwners.length === 0 ||
              destinationOwners.some((owner) => owner !== wallet)
            )
              throw fail();
            let amount: unknown;
            if (instruction.parsed.type.endsWith("Checked")) {
              const checked = z
                .object({
                  amount: z.string().regex(/^\d+$/),
                  decimals: z.union([z.literal(6), z.literal(6n)]),
                })
                .safeParse(info.tokenAmount);
              if (info.mint !== context.mint || !checked.success) throw fail();
              amount = checked.data.amount;
            } else amount = info.amount;
            if (minting && (info.mint !== context.mint || typeof info.mintAuthority !== "string"))
              throw fail();
            if (typeof amount !== "string" || amount.length > 20 || !/^\d+$/.test(amount))
              throw fail();
            const amountAtomic = BigInt(amount);
            if (amountAtomic === 0n) continue;
            if (amountAtomic > MAX_ATOMIC) throw fail();
            deposits.push({
              network: env.SOLANA_NETWORK,
              tokenMint: context.mint,
              signature: item.signature,
              instructionIndex: index,
              sourceWalletAddress: address(
                minting ? (info.mintAuthority as string) : sourceOwners[0],
              ),
              destinationWalletAddress: wallet,
              sourceTokenAccountAddress: sourceAddress,
              destinationTokenAccountAddress: ata,
              amountAtomic,
              slot: tx.slot,
              finalizedAt: new Date(Number(tx.blockTime) * 1000),
            });
          }
        }
        const head = state.head ?? signatures[0]?.signature ?? state.watermark;
        const nextCheckpoint = JSON.stringify(
          signatures.length === limit
            ? {
                version: 1,
                watermark: state.watermark,
                head,
                before: signatures[signatures.length - 1].signature,
              }
            : { version: 1, watermark: head, head: null, before: null },
        );
        return { deposits, nextCheckpoint };
      }, signal);
    },
  };
}
