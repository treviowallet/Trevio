import { z } from "zod";
import type {
  PrismaClient,
  Treasury,
  TreasuryBalanceObservation,
} from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { ApiError } from "../../plugins/errors.js";
import { MAX_ATOMIC, formatUsdc } from "../../utils/money.js";

const observationSchema = z.strictObject({
  amountAtomic: z.bigint().min(0n).max(MAX_ATOMIC),
  slot: z.bigint().min(0n).max(MAX_ATOMIC),
  observedAt: z.date(),
  commitment: z.literal("finalized"),
  status: z.enum(["RECONCILED", "UNRECONCILED"]),
  attemptVersion: z.number().int().min(0).max(2147483647),
});
export type BalanceSnapshot = z.infer<typeof observationSchema>;
export type TreasuryScope = { companyId: string; treasuryId: string };

export async function lockTreasury(tx: Transaction, scope: TreasuryScope): Promise<Treasury> {
  await tx.$queryRaw`SELECT id FROM trevio.treasuries WHERE company_id=${scope.companyId}::uuid AND id=${scope.treasuryId}::uuid FOR UPDATE`;
  const treasury = await tx.treasury.findFirst({
    where: { companyId: scope.companyId, id: scope.treasuryId },
  });
  if (!treasury) throw new ApiError(404, "NOT_FOUND", "Treasury not found");
  return treasury;
}
export function requireOperationalTreasury(treasury: Treasury): void {
  if (treasury.status !== "ACTIVE")
    throw new ApiError(409, "TREASURY_NOT_OPERATIONAL", "Treasury is not operational");
}
export async function latestObservation(tx: Transaction | PrismaClient, scope: TreasuryScope) {
  return tx.treasuryBalanceObservation.findFirst({
    where: { companyId: scope.companyId, treasuryId: scope.treasuryId },
    orderBy: { slot: "desc" },
  });
}
export function balanceObservationDto(
  observation: TreasuryBalanceObservation | null,
  now: Date,
  maxAgeMs: number,
) {
  const stale =
    !observation ||
    observation.observedAt.getTime() > now.getTime() ||
    now.getTime() - observation.observedAt.getTime() > maxAgeMs;
  return {
    amount: observation ? formatUsdc(observation.amountAtomic) : null,
    slot: observation?.slot.toString() ?? null,
    observedAt: observation?.observedAt.toISOString() ?? null,
    status: observation?.status ?? "UNOBSERVED",
    stale,
  };
}
// Call under the shared Treasury lock and READ COMMITTED transaction. Freshness alone
// is not availability: financial callers still compute D/R/L/Ru from the same transaction.
export async function requireUsableBalance(
  tx: Transaction,
  treasury: Treasury,
  now: Date,
  maxAgeMs: number,
) {
  requireOperationalTreasury(treasury);
  const latest = await latestObservation(tx, {
    companyId: treasury.companyId,
    treasuryId: treasury.id,
  });
  if (
    !latest ||
    latest.status !== "RECONCILED" ||
    latest.attemptVersion !== treasury.attemptVersion ||
    balanceObservationDto(latest, now, maxAgeMs).stale
  ) {
    throw new ApiError(
      409,
      "BALANCE_RECONCILIATION_REQUIRED",
      "Fresh reconciled balance is required",
    );
  }
  return latest;
}

export async function publishBalanceObservation(
  tx: Transaction,
  scope: TreasuryScope,
  input: BalanceSnapshot,
  now: Date,
) {
  const parsed = observationSchema.safeParse(input);
  if (!parsed.success || input.observedAt.getTime() > now.getTime())
    throw new ApiError(502, "INVALID_BALANCE_OBSERVATION", "Invalid finalized balance observation");
  const snapshot = parsed.data;
  const treasury = await lockTreasury(tx, scope);
  if (snapshot.attemptVersion !== treasury.attemptVersion)
    throw new ApiError(
      409,
      "BALANCE_OBSERVATION_FENCED",
      "Payment attempts changed; reconcile again",
    );
  const latest = await latestObservation(tx, scope);
  if (latest && snapshot.slot < latest.slot)
    throw new ApiError(
      409,
      "BALANCE_OBSERVATION_OUTDATED",
      "Balance observation is older than current snapshot",
    );
  // Until signature reconciliation supplies conclusive history, any unresolved known
  // attempt blocks a usable snapshot. Never infer inclusion from an aggregate balance.
  const unresolved = await tx.blockchainTransaction.count({
    where: {
      companyId: scope.companyId,
      treasuryId: scope.treasuryId,
      kind: { in: ["EXPENSE_PAYMENT", "SANDBOX_TOPUP"] },
      status: { in: ["PREPARED", "SUBMITTED"] },
    },
  });
  const status = unresolved ? "UNRECONCILED" : snapshot.status;
  if (latest?.slot === snapshot.slot) {
    if (latest.amountAtomic !== snapshot.amountAtomic)
      throw new ApiError(
        409,
        "BALANCE_OBSERVATION_CONFLICT",
        "Finalized balance conflicts with stored snapshot",
      );
    if (latest.status === status && latest.attemptVersion === snapshot.attemptVersion)
      return latest;
    // A later reconciliation can resolve the same chain slot; preserve observation time.
    return tx.treasuryBalanceObservation.update({
      where: { id: latest.id },
      data: { status, attemptVersion: snapshot.attemptVersion },
    });
  }
  return tx.treasuryBalanceObservation.create({
    data: { ...snapshot, companyId: scope.companyId, treasuryId: scope.treasuryId, status },
  });
}
