import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";

export type ExpenseOutcome =
  | { status: "FINALIZED"; slot: bigint; finalizedAt: Date }
  | { status: "DEFINITIVE_FAILURE"; failureCode: string }
  | { status: "PENDING" | "UNKNOWN" | "TIMEOUT" };

// Internal only. A worker must supply a transactional lease fence; a reconciler
// holds the same financial locks. No HTTP route can manufacture a chain proof.
export async function settleExpense(
  prisma: PrismaClient,
  scope: { companyId: string; expenseId: string; attemptId: string },
  outcome: ExpenseOutcome,
  fence?: {
    assert: (tx: Transaction) => Promise<void>;
    complete: (tx: Transaction) => Promise<void>;
  },
) {
  if (["PENDING", "UNKNOWN", "TIMEOUT"].includes(outcome.status)) return "PENDING" as const;
  const expense = await prisma.expense.findFirst({
    where: { companyId: scope.companyId, id: scope.expenseId },
  });
  if (!expense) throw new ApiError(404, "NOT_FOUND", "Expense not found");
  return financialTransaction(
    prisma,
    {
      companyId: scope.companyId,
      treasuryIds: [expense.treasuryId],
      employeeIds: [expense.employeeId],
      budgetIds: [expense.categoryBudgetId],
    },
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM trevio.expenses WHERE company_id=${scope.companyId}::uuid AND id=${scope.expenseId}::uuid FOR UPDATE`;
      if (fence) await fence.assert(tx);
      const current = await tx.expense.findUniqueOrThrow({ where: { id: expense.id } });
      const treasury = await tx.treasury.findUniqueOrThrow({ where: { id: expense.treasuryId } });
      const attempt = await tx.blockchainTransaction.findFirst({
        where: {
          companyId: scope.companyId,
          id: scope.attemptId,
          expenseId: expense.id,
          kind: "EXPENSE_PAYMENT",
        },
      });
      if (
        !attempt ||
        attempt.treasuryId !== current.treasuryId ||
        attempt.amountAtomic !== current.amountAtomic ||
        attempt.destinationWalletAddress !== current.recipientWalletAddress ||
        attempt.sourceWalletAddress !== treasury.walletAddress ||
        attempt.network !== treasury.network ||
        attempt.tokenMint !== treasury.tokenMint
      )
        throw new ApiError(
          409,
          "PAYMENT_PROVENANCE_CONFLICT",
          "Payment proof does not match the authorized expense",
        );
      const reservation = await tx.expenseReservation.findFirst({
        where: { companyId: scope.companyId, expenseId: expense.id },
      });
      if (
        current.status === "CONFIRMED" &&
        reservation?.status === "CONSUMED" &&
        attempt.status === "FINALIZED"
      )
        return "REPLAY" as const;
      if (
        current.status === "FAILED" &&
        reservation?.status === "RELEASED" &&
        attempt.status === "FAILED"
      )
        return "REPLAY" as const;
      if (
        !reservation ||
        reservation.status !== "ACTIVE" ||
        !["APPROVED", "SUBMITTING", "SUBMITTED"].includes(current.status) ||
        !["PREPARED", "SUBMITTED"].includes(attempt.status)
      )
        throw new ApiError(
          409,
          "EXPENSE_SETTLEMENT_CONFLICT",
          "Expense is not awaiting this payment proof",
        );
      if (outcome.status === "FINALIZED") {
        if (
          outcome.slot < 0n ||
          !Number.isFinite(outcome.finalizedAt.getTime()) ||
          outcome.finalizedAt > new Date()
        )
          throw new ApiError(502, "INVALID_PAYMENT_PROOF", "Invalid finalized payment proof");
        await tx.blockchainTransaction.update({
          where: { id: attempt.id },
          data: {
            status: "FINALIZED",
            slot: outcome.slot,
            finalizedAt: outcome.finalizedAt,
            failureCode: null,
          },
        });
        await tx.expenseReservation.update({
          where: { id: reservation.id },
          data: { status: "CONSUMED", resolvedAt: outcome.finalizedAt },
        });
        await tx.expense.update({
          where: { id: expense.id },
          data: { status: "CONFIRMED", settledAt: outcome.finalizedAt },
        });
      } else if (outcome.status === "DEFINITIVE_FAILURE") {
        if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(outcome.failureCode))
          throw new ApiError(502, "INVALID_PAYMENT_PROOF", "Invalid payment failure code");
        const now = new Date();
        await tx.blockchainTransaction.update({
          where: { id: attempt.id },
          data: { status: "FAILED", failureCode: outcome.failureCode },
        });
        await tx.expenseReservation.update({
          where: { id: reservation.id },
          data: { status: "RELEASED", resolvedAt: now },
        });
        await tx.expense.update({
          where: { id: expense.id },
          data: {
            status: "FAILED",
            declineCode: outcome.failureCode,
            declineReason: "Payment failed definitively",
          },
        });
      } else throw new ApiError(502, "INVALID_PAYMENT_PROOF", "Unsupported payment proof");
      await tx.auditEvent.create({
        data: {
          companyId: scope.companyId,
          action: outcome.status === "FINALIZED" ? "EXPENSE_CONFIRMED" : "EXPENSE_FAILED",
          entityType: "Expense",
          entityId: expense.id,
          after: { attemptId: attempt.id, signature: attempt.signature },
        },
      });
      // The conditional job update is the final write: an expired/replaced lease
      // rolls back proof, reserve conversion, expense and audit together.
      if (fence) await fence.complete(tx);
      else
        await tx.paymentJob.updateMany({
          where: { companyId: scope.companyId, expenseId: expense.id },
          data: { status: "DONE", leaseToken: null, leaseUntil: null, lastError: null },
        });
      return "SETTLED" as const;
    },
  );
}
