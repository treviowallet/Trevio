import { z } from "zod";
import { isAddress, isSignature, isBlockhash } from "@solana/kit";
import type { Environment } from "../../config/env.js";
import type {
  PrismaClient,
  Expense,
  BlockchainTransaction,
} from "../../generated/prisma/client.js";
import type { PaymentGateway, PreparedTransfer } from "../../gateways/payments.js";
import type { SandboxFundingGateway } from "../../gateways/solana/funding.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { MAX_ATOMIC } from "../../utils/money.js";
import { settleExpense } from "../expenses/settlement.js";
import { signerResolver, type FundingSignerSource } from "../treasuries/signers.js";
import { assertPaymentLease, finishPaymentLease, type PaymentLease, LeaseLost } from "./leases.js";
import { revalidateExpense, type AuthorizationGuard } from "./revalidation.js";
import type { RoundDeadline } from "./deadline.js";
import { checkCompanyAccess, lockCompanyAccess } from "../companies/access.js";
import { solanaNetworkSchema } from "../../config/solana-network.js";

export type PaymentDependencies = {
  gateway?: PaymentGateway;
  funding?: FundingSignerSource;
  fundingGateway?: SandboxFundingGateway;
};
export const preparedSchema = z.strictObject({
  network: solanaNetworkSchema,
  tokenMint: z.string().refine(isAddress),
  sourceWalletAddress: z.string().refine(isAddress),
  destinationWalletAddress: z.string().refine(isAddress),
  amountAtomic: z.bigint().positive().max(MAX_ATOMIC),
  signature: z.string().refine(isSignature),
  signedTransaction: z
    .string()
    .min(1)
    .max(1800)
    .refine((value) => Buffer.from(value, "base64").toString("base64") === value),
  recentBlockhash: z.string().refine(isBlockhash),
  lastValidBlockHeight: z.bigint().nonnegative().max(MAX_ATOMIC),
  sourceTokenAccountAddress: z.string().refine(isAddress),
  destinationTokenAccountAddress: z.string().refine(isAddress),
  instructionIndex: z.number().int().nonnegative(),
});

async function persistPrepared(
  prisma: PrismaClient,
  lease: PaymentLease,
  expense: Expense,
  guard: AuthorizationGuard,
  input: PreparedTransfer,
) {
  const parsed = preparedSchema.safeParse(input);
  if (!parsed.success)
    throw new ApiError(502, "INVALID_PREPARED_TRANSFER", "Invalid prepared transfer");
  return financialTransaction(
    prisma,
    {
      companyId: lease.companyId,
      treasuryIds: [expense.treasuryId],
      employeeIds: [expense.employeeId],
      budgetIds: [expense.categoryBudgetId],
    },
    async (tx) => {
      const company = await lockCompanyAccess(tx, lease.companyId);
      const employee = await tx.employee.findUniqueOrThrow({ where: { id: expense.employeeId } });
      const account = await tx.spendingAccount.findUniqueOrThrow({
        where: { id: expense.spendingAccountId },
      });
      const treasury = await tx.treasury.findUniqueOrThrow({ where: { id: expense.treasuryId } });
      const budget = await tx.categoryBudget.findUniqueOrThrow({
        where: { id: expense.categoryBudgetId },
      });
      await tx.$queryRaw`SELECT id FROM trevio.categories WHERE company_id=${lease.companyId}::uuid AND id=${expense.categoryId}::uuid FOR SHARE`;
      const category = await tx.category.findUniqueOrThrow({ where: { id: expense.categoryId } });
      if (employee.activePolicyId)
        await tx.$queryRaw`SELECT id FROM trevio.spending_policies WHERE company_id=${lease.companyId}::uuid AND id=${employee.activePolicyId}::uuid FOR SHARE`;
      const policy = employee.activePolicyId
        ? await tx.spendingPolicy.findUniqueOrThrow({ where: { id: employee.activePolicyId } })
        : null;
      await assertPaymentLease(tx, lease);
      if (
        company.accessVersion !== guard.companyAccessVersion ||
        employee.status !== "ACTIVE" ||
        employee.authorizationEpoch !== guard.epoch ||
        employee.activePolicyId !== guard.policyId ||
        policy?.version !== guard.policyVersion ||
        budget.monthlyLimitAtomic !== guard.budgetLimit ||
        budget.status !== guard.budgetStatus ||
        category.status !== guard.categoryStatus ||
        account.status !== guard.accountStatus ||
        treasury.status !== "ACTIVE" ||
        treasury.attemptVersion !== guard.treasuryVersion
      )
        throw new ApiError(
          409,
          "AUTHORIZATION_CHANGED",
          "Authorization changed during preparation",
        );
      if (
        input.amountAtomic !== expense.amountAtomic ||
        input.destinationWalletAddress !== expense.recipientWalletAddress ||
        input.sourceWalletAddress !== treasury.walletAddress ||
        input.network !== treasury.network ||
        input.tokenMint !== treasury.tokenMint
      )
        throw new ApiError(
          502,
          "INVALID_PREPARED_TRANSFER",
          "Prepared transfer does not match authorization",
        );
      const current = await tx.expense.findUniqueOrThrow({ where: { id: expense.id } });
      if (current.status !== "APPROVED")
        throw new ApiError(409, "AUTHORIZATION_CHANGED", "Expense is no longer approved");
      const attempt = await tx.blockchainTransaction.create({
        data: {
          ...parsed.data,
          companyId: lease.companyId,
          treasuryId: expense.treasuryId,
          expenseId: expense.id,
          kind: "EXPENSE_PAYMENT",
          status: "PREPARED",
        },
      });
      await tx.treasury.update({
        where: { id: treasury.id },
        data: { attemptVersion: { increment: 1 } },
      });
      await tx.expense.update({ where: { id: expense.id }, data: { status: "SUBMITTING" } });
      await tx.auditEvent.create({
        data: {
          companyId: lease.companyId,
          action: "PAYMENT_PREPARED",
          entityType: "Expense",
          entityId: expense.id,
          after: { attemptId: attempt.id, network: attempt.network, signature: attempt.signature },
        },
      });
      await assertPaymentLease(tx, lease);
      return attempt;
    },
  );
}

export async function runExpensePayment(
  prisma: PrismaClient,
  env: Environment,
  dependencies: PaymentDependencies,
  lease: PaymentLease,
  deadline: RoundDeadline,
) {
  const expense = lease.expenseId
    ? await prisma.expense.findFirst({ where: { companyId: lease.companyId, id: lease.expenseId } })
    : null;
  if (!expense) return defer("PAYMENT_OWNER_UNAVAILABLE");
  async function defer(code: string, intervention = false) {
    await prisma.$transaction((tx) =>
      finishPaymentLease(tx, lease, intervention ? "INTERVENTION" : "WAITING", code),
    );
    return "WAITING" as const;
  }
  try {
    if (["CONFIRMED", "FAILED", "DECLINED", "CANCELLED"].includes(expense.status)) {
      await prisma.$transaction((tx) => finishPaymentLease(tx, lease, "DONE", null));
      return "DONE" as const;
    }
    if (!dependencies.gateway) return await defer("PAYMENT_GATEWAY_UNAVAILABLE");
    let attempt: BlockchainTransaction | null = await prisma.blockchainTransaction.findFirst({
      where: {
        companyId: lease.companyId,
        expenseId: expense.id,
        kind: "EXPENSE_PAYMENT",
        status: { in: ["PREPARED", "SUBMITTED"] },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!attempt) {
      const authorization = await revalidateExpense(prisma, env, lease, expense);
      if (!authorization) return "DONE" as const;
      if (!deadline.canStart()) return await defer("WORKER_DEADLINE");
      const prepared = await signerResolver(prisma, env, dependencies.funding).withTreasury(
        lease.companyId,
        expense.treasuryId,
        (signer) =>
          deadline.run((signal) =>
            dependencies.gateway!.prepareTransfer(
              {
                network: env.SOLANA_NETWORK,
                tokenMint: env.USDC_MINT,
                sourceWalletAddress: authorization.treasury.walletAddress,
                destinationWalletAddress: expense.recipientWalletAddress,
                amountAtomic: expense.amountAtomic,
              },
              signer,
              signal,
            ),
          ),
      );
      attempt = await persistPrepared(
        prisma,
        lease,
        authorization.expense,
        authorization.guard,
        prepared,
      );
      // No broadcast is possible until persistPrepared has committed.
    }
    if (!deadline.canStart()) return await defer("WORKER_DEADLINE");
    const outcome = await deadline.run((signal) =>
      dependencies.gateway!.getTransferStatus(attempt!, signal),
    );
    if (outcome.status === "FINALIZED" || outcome.status === "FAILED") {
      await settleExpense(
        prisma,
        { companyId: lease.companyId, expenseId: expense.id, attemptId: attempt.id },
        outcome.status === "FINALIZED"
          ? outcome
          : { status: "DEFINITIVE_FAILURE", failureCode: outcome.failureCode },
        {
          assert: (tx) => assertPaymentLease(tx, lease),
          complete: (tx) => finishPaymentLease(tx, lease, "DONE", null),
        },
      );
      return "DONE" as const;
    }
    if (outcome.status === "EXPIRED") {
      if (
        !outcome.historicalSearch ||
        !outcome.signatureAbsent ||
        attempt.lastValidBlockHeight === null ||
        outcome.finalizedBlockHeight <= attempt.lastValidBlockHeight
      )
        return await defer("EXPIRATION_NOT_PROVEN", lease.attempts >= 12);
      await financialTransaction(
        prisma,
        {
          companyId: lease.companyId,
          treasuryIds: [expense.treasuryId],
          employeeIds: [expense.employeeId],
          budgetIds: [expense.categoryBudgetId],
        },
        async (tx) => {
          await assertPaymentLease(tx, lease);
          const changed = await tx.blockchainTransaction.updateMany({
            where: {
              companyId: lease.companyId,
              id: attempt!.id,
              status: { in: ["PREPARED", "SUBMITTED"] },
            },
            data: { status: "EXPIRED", failureCode: "BLOCKHASH_EXPIRED_PROVEN" },
          });
          if (changed.count !== 1) throw new LeaseLost();
          await tx.expense.update({ where: { id: expense.id }, data: { status: "APPROVED" } });
          await tx.auditEvent.create({
            data: {
              companyId: lease.companyId,
              action: "PAYMENT_EXPIRATION_PROVEN",
              entityType: "Expense",
              entityId: expense.id,
              after: { attemptId: attempt!.id, signature: attempt!.signature },
            },
          });
          await finishPaymentLease(tx, lease, "WAITING", "BLOCKHASH_EXPIRED_PROVEN");
        },
      );
      return "WAITING" as const;
    }
    if (outcome.status === "UNKNOWN")
      return await defer("PAYMENT_RECONCILIATION_UNKNOWN", lease.attempts >= 12);
    if (!deadline.canStart()) return await defer("WORKER_DEADLINE");
    // Prove current ownership immediately before retransmitting the SAME bytes.
    await checkCompanyAccess(prisma, lease.companyId);
    await prisma.$transaction((tx) => assertPaymentLease(tx, lease));
    await deadline.run((signal) => dependencies.gateway!.broadcast(attempt!, signal));
    await financialTransaction(
      prisma,
      {
        companyId: lease.companyId,
        treasuryIds: [expense.treasuryId],
        employeeIds: [expense.employeeId],
        budgetIds: [expense.categoryBudgetId],
      },
      async (tx) => {
        await assertPaymentLease(tx, lease);
        await tx.blockchainTransaction.updateMany({
          where: { companyId: lease.companyId, id: attempt!.id, status: "PREPARED" },
          data: { status: "SUBMITTED", submittedAt: new Date() },
        });
        await tx.expense.update({ where: { id: expense.id }, data: { status: "SUBMITTED" } });
        await finishPaymentLease(tx, lease, "WAITING", "AWAITING_FINALIZED");
      },
    );
    return "WAITING" as const;
  } catch (error) {
    if (error instanceof LeaseLost) return "FENCED" as const;
    const code =
      error instanceof ApiError &&
      [
        "AUTHORIZATION_CHANGED",
        "BALANCE_RECONCILIATION_REQUIRED",
        "SIGNER_UNAVAILABLE",
        "COMPANY_NOT_APPROVED",
      ].includes(error.code)
        ? error.code
        : "PAYMENT_OPERATION_PENDING";
    try {
      await defer(code);
      return code === "PAYMENT_OPERATION_PENDING" ? ("ERROR" as const) : ("WAITING" as const);
    } catch (lost) {
      if (lost instanceof LeaseLost) return "FENCED" as const;
      throw lost;
    }
  }
}
