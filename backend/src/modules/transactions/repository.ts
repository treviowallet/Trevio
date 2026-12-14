import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { ApiError } from "../../plugins/errors.js";
import {
  solanaNetworkSchema,
  nativeUsdcSchema,
  matchesNativeUsdc,
} from "../../config/solana-network.js";
import { MAX_ATOMIC } from "../../utils/money.js";

export type PaymentIdentity = { network: string; signature: string };
export type DepositIdentity = PaymentIdentity & { instructionIndex: number; treasuryId: string };
type Reader = Pick<PrismaClient, "blockchainTransaction">;
const paymentKinds = ["EXPENSE_PAYMENT", "SANDBOX_TOPUP"] as const;

export function transactionRepository(database: Reader) {
  return {
    findPayment(companyId: string, identity: PaymentIdentity) {
      // The partial unique index is SQL-only. Signature alone could return a deposit.
      return database.blockchainTransaction.findFirst({
        where: {
          companyId,
          network: identity.network,
          signature: identity.signature,
          kind: { in: [...paymentKinds] },
        },
      });
    },
    findDeposit(companyId: string, identity: DepositIdentity) {
      return database.blockchainTransaction.findUnique({
        where: {
          companyId,
          kind: "TREASURY_DEPOSIT",
          network_signature_instructionIndex_treasuryId: {
            network: identity.network,
            signature: identity.signature,
            instructionIndex: identity.instructionIndex,
            treasuryId: identity.treasuryId,
          },
        },
      });
    },
  };
}

const depositObservationSchema = z
  .object({
    network: solanaNetworkSchema,
    signature: z.string().min(1),
    instructionIndex: z.number().int().min(0).max(2_147_483_647),
    tokenMint: nativeUsdcSchema,
    amountAtomic: z.bigint().positive().max(MAX_ATOMIC),
    slot: z.bigint().nonnegative().max(MAX_ATOMIC),
    finalizedAt: z.date(),
    sourceWalletAddress: z.string().min(1),
    destinationWalletAddress: z.string().min(1),
    sourceTokenAccountAddress: z.string().min(1).nullable().optional(),
    destinationTokenAccountAddress: z.string().min(1).nullable().optional(),
  })
  .strict();
export type DepositObservation = z.input<typeof depositObservationSchema>;

// Internal persistence primitive for finalized observations, not an HTTP endpoint
// or RPC scanner. Caller owns the transaction and reconciliation/checkpoint gates.
export async function recordObservedDeposit(
  tx: Transaction,
  scope: { companyId: string; treasuryId: string },
  observation: DepositObservation,
) {
  const parsed = depositObservationSchema.safeParse(observation);
  if (!parsed.success)
    throw new ApiError(502, "INVALID_DEPOSIT_OBSERVATION", "Invalid finalized deposit observation");
  const data = parsed.data;
  if (!matchesNativeUsdc(data.network, data.tokenMint))
    throw new ApiError(502, "INVALID_DEPOSIT_OBSERVATION", "Deposit network and mint mismatch");
  const treasury = await tx.treasury.findFirst({
    where: {
      id: scope.treasuryId,
      companyId: scope.companyId,
      network: data.network,
      tokenMint: data.tokenMint,
      walletAddress: data.destinationWalletAddress,
    },
  });
  if (!treasury) throw new ApiError(404, "NOT_FOUND", "Resource not found");
  const identity: DepositIdentity = {
    network: data.network,
    signature: data.signature,
    instructionIndex: data.instructionIndex,
    treasuryId: scope.treasuryId,
  };

  // INSERT ... ON CONFLICT DO NOTHING waits for a concurrent winner without
  // aborting the transaction. Never update a historical observation on replay.
  await tx.blockchainTransaction.createMany({
    data: {
      ...data,
      companyId: scope.companyId,
      treasuryId: scope.treasuryId,
      kind: "TREASURY_DEPOSIT",
      status: "FINALIZED",
    },
    skipDuplicates: true,
  });
  const existing = await transactionRepository(tx).findDeposit(scope.companyId, identity);
  if (!existing)
    throw new ApiError(
      409,
      "DEPOSIT_OBSERVATION_CONFLICT",
      "Deposit identity could not be recovered",
    );
  if (
    existing.amountAtomic !== data.amountAtomic ||
    existing.slot !== data.slot ||
    existing.tokenMint !== data.tokenMint ||
    existing.sourceWalletAddress !== data.sourceWalletAddress ||
    existing.destinationWalletAddress !== data.destinationWalletAddress ||
    existing.sourceTokenAccountAddress !== (data.sourceTokenAccountAddress ?? null) ||
    existing.destinationTokenAccountAddress !== (data.destinationTokenAccountAddress ?? null)
  ) {
    throw new ApiError(
      409,
      "DEPOSIT_OBSERVATION_CONFLICT",
      "Deposit identity was observed with different chain data",
    );
  }
  // finalizedAt is when first observed; a later replay may have a later local time.
  return existing;
}
