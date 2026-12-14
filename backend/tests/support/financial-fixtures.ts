import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { formatUsdc } from "../../src/utils/money.js";
import { policyPeriod, dailyPeriod } from "../../src/utils/periods.js";
import { publishBalanceObservation } from "../../src/modules/treasuries/observations.js";
import type { CompanyFixture } from "./fixtures.js";

// Fabricated finances stay strictly within the explicit local integration database.
export async function observeTestBalance(
  prisma: PrismaClient,
  fixture: CompanyFixture,
  amountAtomic: bigint,
  now: Date,
  slot = 100n,
) {
  await prisma.treasury.update({ where: { id: fixture.treasury.id }, data: { status: "ACTIVE" } });
  return prisma.$transaction((tx) =>
    publishBalanceObservation(
      tx,
      { companyId: fixture.companyId, treasuryId: fixture.treasury.id },
      {
        amountAtomic,
        slot,
        observedAt: now,
        commitment: "finalized",
        status: "RECONCILED",
        attemptVersion: 0,
      },
      now,
    ),
  );
}
export async function committedExpense(
  prisma: PrismaClient,
  fixture: CompanyFixture,
  input: {
    amountAtomic: bigint;
    at: Date;
    confirmed?: boolean;
    employeeId?: string;
    accountId?: string;
    assignmentId?: string;
    budgetId?: string;
    categoryId?: string;
    budgetLimit?: bigint | null;
    finalizedSlot?: bigint;
  },
) {
  return prisma.$transaction(async (tx) => {
    const period = policyPeriod("MONTHLY", fixture.company.timezone, () => input.at);
    const day = dailyPeriod(fixture.company.timezone, () => input.at);
    const employeeId = input.employeeId ?? fixture.employee.id;
    const budgetId = input.budgetId ?? fixture.budget.id;
    const expense = await tx.expense.create({
      data: {
        companyId: fixture.companyId,
        employeeId,
        spendingAccountId: input.accountId ?? fixture.account.id,
        spendingAccountAssignmentId: input.assignmentId ?? fixture.assignment.id,
        treasuryId: fixture.treasury.id,
        categoryId: input.categoryId ?? fixture.category.id,
        categoryBudgetId: budgetId,
        amountAtomic: input.amountAtomic,
        recipientWalletAddress: "fixture-recipient",
        status: input.confirmed ? "CONFIRMED" : "APPROVED",
        settledAt: input.confirmed ? input.at : null,
        reservedAt: input.at,
        policyId: fixture.policy.id,
        policyVersion: 1,
        idempotencyKey: randomUUID(),
        requestHash: "c".repeat(64),
        policyPeriodStart: period.start,
        policyPeriodEnd: period.end,
        budgetPeriodStart: period.start,
        budgetPeriodEnd: period.end,
      },
    });
    await tx.expenseEvaluation.create({
      data: {
        companyId: fixture.companyId,
        expenseId: expense.id,
        version: 1,
        approved: true,
        evaluatedAt: input.at,
        policySnapshot: {},
        evaluation: {
          budget: {
            monthlyLimit:
              input.budgetLimit === null ? null : formatUsdc(input.budgetLimit ?? 100_000_000n),
          },
        },
      },
    });
    await tx.expenseReservation.create({
      data: {
        companyId: fixture.companyId,
        expenseId: expense.id,
        employeeId,
        treasuryId: fixture.treasury.id,
        categoryBudgetId: budgetId,
        amountAtomic: input.amountAtomic,
        status: input.confirmed ? "CONSUMED" : "ACTIVE",
        resolvedAt: input.confirmed ? input.at : null,
        policyPeriodStart: period.start,
        policyPeriodEnd: period.end,
        dailyPeriodStart: day.start,
        dailyPeriodEnd: day.end!,
        budgetPeriodStart: period.start,
        budgetPeriodEnd: period.end!,
      },
    });
    if (input.finalizedSlot !== undefined)
      await tx.blockchainTransaction.create({
        data: {
          companyId: fixture.companyId,
          treasuryId: fixture.treasury.id,
          expenseId: expense.id,
          kind: "EXPENSE_PAYMENT",
          tokenMint: fixture.treasury.tokenMint,
          amountAtomic: input.amountAtomic,
          signature: randomUUID(),
          signedTransaction: "fake-bytes",
          recentBlockhash: "fake-blockhash",
          lastValidBlockHeight: 100n,
          sourceWalletAddress: fixture.treasury.walletAddress,
          destinationWalletAddress: "fixture-recipient",
          status: "FINALIZED",
          slot: input.finalizedSlot,
          finalizedAt: input.at,
        },
      });
    return expense;
  });
}
