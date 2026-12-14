import type { PrismaClient, Expense } from "../../generated/prisma/client.js";
import type { Environment } from "../../config/env.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { evaluateExpense } from "../expenses/evaluation.js";
import { assertPaymentLease, finishPaymentLease, type PaymentLease } from "./leases.js";

export type AuthorizationGuard = {
  companyAccessVersion: number;
  epoch: number;
  policyId: string | null;
  policyVersion: number | null;
  budgetLimit: bigint | null;
  budgetStatus: string;
  categoryStatus: string;
  accountStatus: string;
  treasuryVersion: number;
};

export async function revalidateExpense(
  prisma: PrismaClient,
  env: Environment,
  lease: PaymentLease,
  expense: Expense,
) {
  return financialTransaction(
    prisma,
    {
      companyId: lease.companyId,
      treasuryIds: [expense.treasuryId],
      employeeIds: [expense.employeeId],
      budgetIds: [expense.categoryBudgetId],
    },
    async (tx) => {
      const current = await tx.expense.findUniqueOrThrow({ where: { id: expense.id } });
      const employee = await tx.employee.findUniqueOrThrow({ where: { id: expense.employeeId } });
      const account = await tx.spendingAccount.findUniqueOrThrow({
        where: { id: expense.spendingAccountId },
      });
      const treasury = await tx.treasury.findUniqueOrThrow({ where: { id: expense.treasuryId } });
      const budget = await tx.categoryBudget.findUniqueOrThrow({
        where: { id: expense.categoryBudgetId },
      });
      const company = await tx.company.findUniqueOrThrow({ where: { id: lease.companyId } });
      await tx.$queryRaw`SELECT id FROM trevio.categories WHERE company_id=${lease.companyId}::uuid AND id=${expense.categoryId}::uuid FOR SHARE`;
      const category = await tx.category.findUniqueOrThrow({ where: { id: expense.categoryId } });
      if (employee.activePolicyId)
        await tx.$queryRaw`SELECT id FROM trevio.spending_policies WHERE company_id=${lease.companyId}::uuid AND id=${employee.activePolicyId}::uuid FOR SHARE`;
      await assertPaymentLease(tx, lease);
      if (!["APPROVED", "SUBMITTING"].includes(current.status)) {
        await finishPaymentLease(tx, lease, "DONE", null);
        return null;
      }
      const active = await tx.blockchainTransaction.count({
        where: {
          companyId: lease.companyId,
          expenseId: expense.id,
          kind: "EXPENSE_PAYMENT",
          status: { in: ["PREPARED", "SUBMITTED"] },
        },
      });
      if (active)
        throw new ApiError(409, "ATTEMPT_ALREADY_EXISTS", "Reconcile the existing payment attempt");
      if (company.accessStatus !== "APPROVED") {
        await tx.expenseReservation.updateMany({
          where: { companyId: lease.companyId, expenseId: expense.id, status: "ACTIVE" },
          data: { status: "RELEASED", resolvedAt: new Date() },
        });
        await tx.expense.update({
          where: { id: expense.id },
          data: {
            status: "CANCELLED",
            declineCode: "COMPANY_NOT_APPROVED",
            declineReason: "Company is not approved for operations",
          },
        });
        await tx.auditEvent.create({
          data: {
            companyId: lease.companyId,
            action: "EXPENSE_CANCELLED_COMPANY_ACCESS",
            entityType: "Expense",
            entityId: expense.id,
            after: { accessStatus: company.accessStatus, accessVersion: company.accessVersion },
          },
        });
        await finishPaymentLease(tx, lease, "DONE", "COMPANY_NOT_APPROVED");
        return null;
      }
      if (treasury.network !== env.SOLANA_NETWORK || treasury.tokenMint !== env.USDC_MINT)
        throw new ApiError(
          409,
          "SOLANA_NETWORK_MISMATCH",
          "Treasury does not match the runtime network",
        );
      const reservation = await tx.expenseReservation.findFirstOrThrow({
        where: { companyId: lease.companyId, expenseId: expense.id, status: "ACTIVE" },
      });
      const now = new Date();
      // Exclude this commitment only inside the locked transaction, then replace it
      // atomically. A failure rolls back the temporary release as well.
      await tx.expenseReservation.update({
        where: { id: reservation.id },
        data: { status: "RELEASED", resolvedAt: now },
      });
      const result = await evaluateExpense(
        tx,
        {
          employee,
          account: { ...account, activeAssignmentId: current.spendingAccountAssignmentId },
          category,
          budget,
          treasury,
          timezone: company.timezone,
        },
        expense.amountAtomic,
        now,
        env.BALANCE_MAX_AGE_MS,
      );
      const previous = await tx.expenseEvaluation.findFirstOrThrow({
        where: { companyId: lease.companyId, expenseId: expense.id },
        orderBy: { version: "desc" },
      });
      const history = await tx.expenseEvaluation.create({
        data: {
          companyId: lease.companyId,
          expenseId: expense.id,
          version: previous.version + 1,
          policyId: result.policy?.id,
          policyVersion: result.policy?.version,
          policySnapshot: result.snapshot,
          evaluation: result.evaluation,
          approved: result.decision.approved,
          evaluatedAt: now,
        },
      });
      const updated = await tx.expense.update({
        where: { id: expense.id },
        data: {
          status: result.decision.approved ? "APPROVED" : "CANCELLED",
          policyId: result.policy?.id ?? null,
          policyVersion: result.policy?.version ?? null,
          policySnapshot: result.snapshot,
          policyEvaluation: result.evaluation,
          currentEvaluationId: history.id,
          declineCode: result.decision.approved ? null : result.decision.code,
          declineReason: result.decision.approved
            ? null
            : "Authorization no longer permits this payment",
          ...(result.decision.approved
            ? {
                reservedAt: now,
                policyPeriodStart: result.period.start,
                policyPeriodEnd: result.period.end,
                dailyPeriodStart: result.day.start,
                dailyPeriodEnd: result.day.end,
                budgetPeriodStart: result.month.start,
                budgetPeriodEnd: result.month.end,
              }
            : {}),
        },
      });
      if (result.decision.approved)
        await tx.expenseReservation.update({
          where: { id: reservation.id },
          data: {
            status: "ACTIVE",
            resolvedAt: null,
            policyPeriodStart: result.period.start,
            policyPeriodEnd: result.period.end,
            dailyPeriodStart: result.day.start,
            dailyPeriodEnd: result.day.end!,
            budgetPeriodStart: result.month.start,
            budgetPeriodEnd: result.month.end!,
          },
        });
      await tx.auditEvent.create({
        data: {
          companyId: lease.companyId,
          action: "EXPENSE_REEVALUATED",
          entityType: "Expense",
          entityId: expense.id,
          before: { evaluationId: previous.id },
          after: {
            evaluationId: history.id,
            approved: result.decision.approved,
            code: result.decision.code,
          },
        },
      });
      if (!result.decision.approved) {
        await finishPaymentLease(tx, lease, "DONE", null);
        return null;
      }
      await assertPaymentLease(tx, lease);
      return {
        expense: updated,
        treasury,
        guard: {
          companyAccessVersion: company.accessVersion,
          epoch: employee.authorizationEpoch,
          policyId: result.policy?.id ?? null,
          policyVersion: result.policy?.version ?? null,
          budgetLimit: budget.monthlyLimitAtomic,
          budgetStatus: budget.status,
          categoryStatus: category.status,
          accountStatus: account.status,
          treasuryVersion: treasury.attemptVersion,
        } satisfies AuthorizationGuard,
      };
    },
  );
}
