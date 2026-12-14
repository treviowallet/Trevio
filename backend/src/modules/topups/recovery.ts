import type { Environment } from "../../config/env.js";
import type { PrismaClient, TopUpStatus } from "../../generated/prisma/client.js";
import type { PaymentGateway } from "../../gateways/payments.js";
import { lockMembership, requireAdmin, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { databaseTime } from "../../utils/database-clock.js";

// Operator-only recovery; never treats another Pix event as a retry instruction.
export async function resumeTopupDelivery(
  prisma: PrismaClient,
  env: Environment,
  scope: CompanyScope,
  orderId: string,
  gateway: PaymentGateway,
) {
  requireAdmin(scope);
  const order = await prisma.topUpOrder.findFirst({
    where: { companyId: scope.companyId, id: orderId },
  });
  if (!order) throw new ApiError(404, "NOT_FOUND", "Order not found");
  const latest = await prisma.blockchainTransaction.findFirst({
    where: { companyId: scope.companyId, topUpOrderId: order.id, kind: "SANDBOX_TOPUP" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const outcome = latest
    ? await gateway.getTransferStatus(latest, AbortSignal.timeout(env.SOLANA_RPC_TIMEOUT_MS))
    : null;
  if (outcome?.status === "UNKNOWN")
    throw new ApiError(409, "DELIVERY_RECONCILIATION_REQUIRED", "Delivery is still inconclusive");
  if (
    outcome?.status === "EXPIRED" &&
    (!outcome.historicalSearch ||
      !outcome.signatureAbsent ||
      latest?.lastValidBlockHeight == null ||
      outcome.finalizedBlockHeight <= latest.lastValidBlockHeight)
  )
    throw new ApiError(409, "DELIVERY_RECONCILIATION_REQUIRED", "Expiration is not proven");
  return financialTransaction(
    prisma,
    { companyId: scope.companyId, treasuryIds: [order.treasuryId] },
    async (tx) => {
      await lockMembership(tx, scope, true);
      const current = await tx.topUpOrder.findFirstOrThrow({
        where: { companyId: scope.companyId, id: order.id },
      });
      if (current.status === "COMPLETED") return { orderId: current.id, status: current.status };
      if (
        !current.paidAt ||
        !["PAYMENT_CONFIRMED", "DELIVERING", "DELIVERY_FAILED"].includes(current.status)
      )
        throw new ApiError(
          409,
          "PAYMENT_NOT_CONFIRMED",
          "Order is not eligible for delivery recovery",
        );
      const attempt = await tx.blockchainTransaction.findFirst({
        where: { companyId: scope.companyId, topUpOrderId: current.id, kind: "SANDBOX_TOPUP" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if (attempt?.id !== latest?.id || attempt?.status !== latest?.status)
        throw new ApiError(409, "DELIVERY_STATE_CHANGED", "Delivery changed during reconciliation");
      const jobs = await tx.$queryRaw<
        { id: string; status: string; leaseUntil: Date | null }[]
      >`SELECT id,status,lease_until AS "leaseUntil" FROM trevio.payment_jobs WHERE company_id=${scope.companyId}::uuid AND top_up_order_id=${current.id}::uuid FOR UPDATE`;
      const job = jobs[0],
        now = await databaseTime(tx);
      if (!job) throw new ApiError(409, "DELIVERY_JOB_MISSING", "Delivery job is missing");
      if (job.status === "RUNNING" && job.leaseUntil && job.leaseUntil > now)
        throw new ApiError(409, "DELIVERY_IN_PROGRESS", "Another worker is processing delivery");
      let status: TopUpStatus = current.status;
      if (attempt && outcome) {
        const quote = await tx.topUpQuote.findFirstOrThrow({
          where: { companyId: scope.companyId, id: current.quoteId },
        });
        const treasury = await tx.treasury.findUniqueOrThrow({ where: { id: current.treasuryId } });
        if (
          attempt.amountAtomic !== quote.usdcAmountAtomic ||
          attempt.destinationWalletAddress !== treasury.walletAddress ||
          attempt.sourceWalletAddress === treasury.walletAddress ||
          attempt.network !== treasury.network ||
          attempt.tokenMint !== treasury.tokenMint
        )
          throw new ApiError(409, "PAYMENT_PROVENANCE_CONFLICT", "Invalid sandbox delivery proof");
        if (outcome.status === "FINALIZED") {
          if (
            !Number.isFinite(outcome.finalizedAt.getTime()) ||
            outcome.finalizedAt > now ||
            outcome.slot < 0n
          )
            throw new ApiError(502, "INVALID_PAYMENT_PROOF", "Invalid finalized proof");
          await tx.blockchainTransaction.update({
            where: { id: attempt.id },
            data: {
              status: "FINALIZED",
              slot: outcome.slot,
              finalizedAt: outcome.finalizedAt,
              failureCode: null,
            },
          });
          await tx.topUpOrder.update({
            where: { id: current.id },
            data: { status: "COMPLETED", settledAt: outcome.finalizedAt },
          });
          status = "COMPLETED";
        } else if (outcome.status === "FAILED" || outcome.status === "EXPIRED") {
          await tx.blockchainTransaction.update({
            where: { id: attempt.id },
            data:
              outcome.status === "FAILED"
                ? { status: "FAILED", failureCode: outcome.failureCode }
                : { status: "EXPIRED", failureCode: "BLOCKHASH_EXPIRED_PROVEN" },
          });
          await tx.topUpOrder.update({
            where: { id: current.id },
            data: { status: "PAYMENT_CONFIRMED" },
          });
          status = "PAYMENT_CONFIRMED";
        } else if (!["PREPARED", "SUBMITTED"].includes(attempt.status))
          throw new ApiError(
            409,
            "DELIVERY_RECONCILIATION_REQUIRED",
            "History conflicts with stored result",
          );
      }
      await tx.paymentJob.update({
        where: { id: job.id },
        data: {
          status: status === "COMPLETED" ? "DONE" : "WAITING",
          nextRunAt: now,
          leaseToken: null,
          leaseUntil: null,
          lastError: null,
        },
      });
      await tx.auditEvent.create({
        data: {
          companyId: scope.companyId,
          actorUserId: scope.actorUserId,
          action: status === "COMPLETED" ? "TOPUP_COMPLETED" : "TOPUP_DELIVERY_RESUMED",
          entityType: "TopUpOrder",
          entityId: current.id,
          before: { status: current.status },
          after: { status, attemptId: attempt?.id ?? null },
        },
      });
      return { orderId: current.id, status };
    },
  );
}
