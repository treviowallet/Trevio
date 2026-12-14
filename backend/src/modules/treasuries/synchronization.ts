import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import type { PaymentGateway } from "../../gateways/payments.js";
import type { TokenWallet } from "../../gateways/solana/rpc.js";
import type { DepositScanner } from "../../gateways/solana/deposits.js";
import { recordObservedDeposit } from "../transactions/repository.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { settleExpense } from "../expenses/settlement.js";
import { publishBalanceObservation } from "./observations.js";
import { LeaseLost, backoffMs, type OutboxLease } from "../workers/leases.js";

export interface BalanceGateway extends PaymentGateway {
  getUsdcBalance(
    wallet: string,
    signal: AbortSignal,
    minContextSlot?: bigint,
  ): Promise<TokenWallet & { commitment: "finalized"; observedAt: Date }>;
}
// Discovery uses database time and a unique server-owned key. It does not reset
// existing leases/backoff, and can run in any stateless worker invocation.
export async function ensureSynchronizationJobs(prisma: PrismaClient) {
  await prisma.$executeRaw`INSERT INTO trevio.outbox_messages (company_id,kind,deduplication_key,payload,next_run_at)
    SELECT company_id,'TREASURY_SYNC',id::text,jsonb_build_object('treasuryId',id),clock_timestamp()
    FROM trevio.treasuries WHERE status IN ('ACTIVE','INACTIVE')
    ON CONFLICT (company_id,kind,deduplication_key) DO NOTHING`;
}
async function assertLease(tx: Transaction, lease: OutboxLease) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM trevio.outbox_messages WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND kind='TREASURY_SYNC' AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp() FOR UPDATE`;
  if (!rows.length) throw new LeaseLost();
}
async function finish(tx: Transaction, env: Environment, lease: OutboxLease, code: string | null) {
  const delay = code
    ? backoffMs(lease.attempts)
    : Math.max(1000, Math.floor(env.BALANCE_MAX_AGE_MS / 2));
  const changed =
    await tx.$executeRaw`UPDATE trevio.outbox_messages SET status='WAITING',attempts=attempts+1,next_run_at=clock_timestamp()+${delay}*interval '1 millisecond',lease_token=NULL,lease_until=NULL,last_error=${code},updated_at=clock_timestamp() WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp()`;
  if (changed !== 1) throw new LeaseLost();
}

export async function runTreasurySynchronization(
  prisma: PrismaClient,
  env: Environment,
  gateway: BalanceGateway,
  lease: OutboxLease,
  signal: AbortSignal,
  scanner?: DepositScanner,
) {
  try {
    const job = await prisma.outboxMessage.findFirst({
      where: {
        id: lease.id,
        companyId: lease.companyId,
        kind: "TREASURY_SYNC",
        status: "RUNNING",
        leaseToken: lease.leaseToken,
      },
      select: { payload: true },
    });
    const payload = z.strictObject({ treasuryId: z.uuid() }).safeParse(job?.payload);
    if (!payload.success)
      throw new ApiError(502, "INVALID_SYNC_JOB", "Invalid synchronization job");
    const scope = { companyId: lease.companyId, treasuryId: payload.data.treasuryId };
    const treasury = await prisma.treasury.findFirstOrThrow({
      where: { companyId: scope.companyId, id: scope.treasuryId },
    });
    const version = treasury.attemptVersion;
    if (treasury.network !== env.SOLANA_NETWORK || treasury.tokenMint !== env.USDC_MINT)
      throw new ApiError(
        409,
        "SOLANA_NETWORK_MISMATCH",
        "Treasury does not match the runtime network",
      );
    const page = scanner
      ? await scanner.scan(treasury.walletAddress, treasury.depositCheckpoint, signal)
      : null;
    const attempts = await prisma.blockchainTransaction.findMany({
      where: {
        ...scope,
        kind: { in: ["EXPENSE_PAYMENT", "SANDBOX_TOPUP"] },
        status: { in: ["PREPARED", "SUBMITTED"] },
      },
      orderBy: { createdAt: "asc" },
      take: 21,
    });
    if (attempts.length > 20)
      throw new ApiError(
        503,
        "SYNC_RECONCILIATION_PENDING",
        "Too many unresolved attempts for this round",
      );
    const latest = await prisma.blockchainTransaction.aggregate({
      where: { ...scope, status: "FINALIZED" },
      _max: { slot: true },
    });
    let horizon = latest._max.slot ?? 0n;
    for (const deposit of page?.deposits ?? []) if (deposit.slot > horizon) horizon = deposit.slot;
    for (const attempt of attempts) {
      signal.throwIfAborted();
      const outcome = await gateway.getTransferStatus(attempt, signal);
      if (outcome.status !== "FINALIZED" && outcome.status !== "FAILED") continue;
      if (outcome.status === "FINALIZED" && outcome.slot > horizon) horizon = outcome.slot;
      if (attempt.kind === "EXPENSE_PAYMENT" && attempt.expenseId) {
        await settleExpense(
          prisma,
          { companyId: scope.companyId, expenseId: attempt.expenseId, attemptId: attempt.id },
          outcome.status === "FINALIZED"
            ? outcome
            : { status: "DEFINITIVE_FAILURE", failureCode: outcome.failureCode },
          {
            assert: (tx) => assertLease(tx, lease),
            complete: async (tx) => {
              await tx.paymentJob.updateMany({
                where: { companyId: scope.companyId, expenseId: attempt.expenseId },
                data: { status: "DONE", leaseToken: null, leaseUntil: null, lastError: null },
              });
            },
          },
        );
      } else if (attempt.kind === "SANDBOX_TOPUP" && attempt.topUpOrderId) {
        // An incoming sandbox payment has no spending reservation to consume.
        // Keep paidAt intact even when delivery fails, and require its saved quote.
        await financialTransaction(
          prisma,
          { companyId: scope.companyId, treasuryIds: [scope.treasuryId] },
          async (tx) => {
            await assertLease(tx, lease);
            const current = await tx.blockchainTransaction.findUniqueOrThrow({
              where: { id: attempt.id },
            });
            if (["FINALIZED", "FAILED"].includes(current.status)) return;
            const order = await tx.topUpOrder.findFirstOrThrow({
              where: { companyId: scope.companyId, id: attempt.topUpOrderId! },
            });
            const quote = await tx.topUpQuote.findFirstOrThrow({
              where: { companyId: scope.companyId, id: order.quoteId },
            });
            if (
              !order.paidAt ||
              order.treasuryId !== scope.treasuryId ||
              quote.treasuryId !== scope.treasuryId ||
              quote.usdcAmountAtomic !== attempt.amountAtomic ||
              attempt.destinationWalletAddress !== treasury.walletAddress ||
              attempt.sourceWalletAddress === treasury.walletAddress ||
              attempt.tokenMint !== treasury.tokenMint ||
              attempt.network !== treasury.network ||
              !["PAYMENT_CONFIRMED", "DELIVERING", "DELIVERY_FAILED"].includes(order.status)
            )
              throw new ApiError(
                409,
                "PAYMENT_PROVENANCE_CONFLICT",
                "Invalid sandbox delivery proof",
              );
            if (
              outcome.status === "FINALIZED" &&
              (!Number.isFinite(outcome.finalizedAt.getTime()) ||
                outcome.finalizedAt > new Date() ||
                outcome.slot < 0n)
            )
              throw new ApiError(502, "INVALID_PAYMENT_PROOF", "Invalid finalized payment proof");
            await tx.blockchainTransaction.update({
              where: { id: attempt.id },
              data:
                outcome.status === "FINALIZED"
                  ? {
                      status: "FINALIZED",
                      slot: outcome.slot,
                      finalizedAt: outcome.finalizedAt,
                      failureCode: null,
                    }
                  : { status: "FAILED", failureCode: outcome.failureCode },
            });
            await tx.topUpOrder.update({
              where: { id: order.id },
              data:
                outcome.status === "FINALIZED"
                  ? { status: "COMPLETED", settledAt: outcome.finalizedAt }
                  : { status: "DELIVERY_FAILED" },
            });
            await tx.paymentJob.updateMany({
              where: { companyId: scope.companyId, topUpOrderId: order.id },
              data: {
                status: outcome.status === "FINALIZED" ? "DONE" : "INTERVENTION",
                leaseToken: null,
                leaseUntil: null,
                lastError: outcome.status === "FINALIZED" ? null : outcome.failureCode,
              },
            });
            await tx.auditEvent.create({
              data: {
                companyId: scope.companyId,
                action:
                  outcome.status === "FINALIZED" ? "TOPUP_COMPLETED" : "TOPUP_DELIVERY_FAILED",
                entityType: "TopUpOrder",
                entityId: order.id,
                after: { attemptId: attempt.id, signature: attempt.signature },
              },
            });
            await assertLease(tx, lease);
          },
        );
      }
    }
    const balance = await gateway.getUsdcBalance(treasury.walletAddress, signal, horizon);
    if (
      !balance.exists ||
      balance.slot < horizon ||
      balance.walletAddress !== treasury.walletAddress
    )
      throw new ApiError(502, "INVALID_BALANCE_OBSERVATION", "Invalid Treasury token account");
    signal.throwIfAborted();
    return await prisma.$transaction(async (tx) => {
      // Lock Treasury before outbox, matching financial settlement order.
      const snapshot = await publishBalanceObservation(
        tx,
        scope,
        {
          amountAtomic: balance.amountAtomic,
          slot: balance.slot,
          observedAt: balance.observedAt,
          commitment: balance.commitment,
          status: "RECONCILED",
          attemptVersion: version,
        },
        new Date(),
      );
      await assertLease(tx, lease);
      if (page) {
        const current = await tx.treasury.findUniqueOrThrow({ where: { id: scope.treasuryId } });
        if (current.depositCheckpoint !== treasury.depositCheckpoint)
          throw new ApiError(
            409,
            "DEPOSIT_CHECKPOINT_FENCED",
            "Deposit history changed during scan",
          );
        for (const deposit of page.deposits) {
          const topup = await tx.blockchainTransaction.findFirst({
            where: {
              ...scope,
              kind: "SANDBOX_TOPUP",
              network: deposit.network,
              signature: deposit.signature,
              instructionIndex: deposit.instructionIndex,
            },
          });
          if (topup) {
            if (
              topup.destinationWalletAddress !== deposit.destinationWalletAddress ||
              topup.amountAtomic !== deposit.amountAtomic ||
              topup.sourceWalletAddress !== deposit.sourceWalletAddress ||
              topup.destinationTokenAccountAddress !== deposit.destinationTokenAccountAddress
            )
              throw new ApiError(
                409,
                "DEPOSIT_OBSERVATION_CONFLICT",
                "Sandbox instruction differs from chain observation",
              );
            continue;
          }
          await recordObservedDeposit(tx, scope, deposit);
        }
        await tx.treasury.update({
          where: { id: scope.treasuryId },
          data: { depositCheckpoint: page.nextCheckpoint },
        });
      }
      await finish(
        tx,
        env,
        lease,
        snapshot.status === "RECONCILED" ? null : "BALANCE_RECONCILIATION_REQUIRED",
      );
      return { status: snapshot.status === "RECONCILED" ? "DONE" : "WAITING" };
    });
  } catch (error) {
    if (error instanceof LeaseLost) return { status: "FENCED" };
    const code =
      error instanceof ApiError &&
      [
        "BALANCE_OBSERVATION_FENCED",
        "BALANCE_OBSERVATION_OUTDATED",
        "BALANCE_RECONCILIATION_REQUIRED",
      ].includes(error.code)
        ? error.code
        : "SYNCHRONIZATION_PENDING";
    try {
      await prisma.$transaction(async (tx) => {
        await assertLease(tx, lease);
        await finish(tx, env, lease, code);
      });
    } catch (lost) {
      if (lost instanceof LeaseLost) return { status: "FENCED" };
      throw lost;
    }
    return { status: "WAITING" };
  }
}
