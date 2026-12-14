import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { DEVNET_USDC_MINT } from "../../src/config/env.js";

// Only used by integration tests, whose entrypoint validates TEST_DATABASE_URL.
// These UUIDs do not create or impersonate users in Supabase Auth.
export async function companyFixture(prisma: PrismaClient) {
  return prisma.$transaction(async (tx) => {
    const authUserId = randomUUID();
    const company = await tx.company.create({
      data: {
        legalName: "Test company",
        displayName: "Test",
        timezone: "America/Sao_Paulo",
        accessStatus: "APPROVED",
        contactEmail: `${authUserId}@example.test`,
      },
    });
    const companyId = company.id;
    const membership = await tx.membership.create({
      data: { companyId, authUserId, role: "ADMIN" },
    });
    const treasuryId = randomUUID();
    const signerReference = `fixture:${treasuryId}`;
    const treasury = await tx.treasury.create({
      data: {
        id: treasuryId,
        companyId,
        name: "Test treasury",
        walletAddress: randomUUID(),
        tokenMint: DEVNET_USDC_MINT,
        signerReference,
      },
    });
    await tx.treasurySigner.create({
      data: {
        companyId,
        treasuryId,
        reference: signerReference,
        encryptedEnvelope: { fixture: true },
      },
    });
    const category = await tx.category.create({
      data: { companyId, name: "Travel", normalizedName: "travel" },
    });
    const budget = await tx.categoryBudget.create({
      data: { companyId, treasuryId, categoryId: category.id, monthlyLimitAtomic: 100_000_000n },
    });
    const policy = await tx.spendingPolicy.create({
      data: {
        companyId,
        name: "Test policy",
        periodType: "MONTHLY",
        periodLimitAtomic: 100_000_000n,
      },
    });
    await tx.policyCategory.create({
      data: { companyId, policyId: policy.id, categoryId: category.id },
    });
    const employee = await tx.employee.create({
      data: {
        companyId,
        name: "Test employee",
        email: "employee@example.test",
        activePolicyId: policy.id,
      },
    });
    const account = await tx.spendingAccount.create({
      data: { companyId, employeeId: employee.id, treasuryId, name: "Test account" },
    });
    const assignment = await tx.spendingAccountAssignment.create({
      data: {
        companyId,
        spendingAccountId: account.id,
        employeeId: employee.id,
        treasuryId,
        revision: 1,
      },
    });
    await tx.spendingAccount.update({
      where: { id: account.id },
      data: { activeAssignmentId: assignment.id },
    });
    const expense = await tx.expense.create({
      data: {
        companyId,
        employeeId: employee.id,
        spendingAccountId: account.id,
        spendingAccountAssignmentId: assignment.id,
        treasuryId,
        categoryId: category.id,
        categoryBudgetId: budget.id,
        amountAtomic: 1_000_000n,
        recipientWalletAddress: "fixture-recipient",
        status: "APPROVED",
        policyId: policy.id,
        policyVersion: 1,
        idempotencyKey: randomUUID(),
        requestHash: "a".repeat(64),
      },
    });
    const evaluation = await tx.expenseEvaluation.create({
      data: {
        companyId,
        expenseId: expense.id,
        version: 1,
        policyId: policy.id,
        policyVersion: 1,
        policySnapshot: {},
        evaluation: {},
        approved: true,
        evaluatedAt: new Date(),
      },
    });
    await tx.expense.update({
      where: { id: expense.id },
      data: { currentEvaluationId: evaluation.id },
    });
    const quote = await tx.topUpQuote.create({
      data: {
        companyId,
        treasuryId,
        fiatAmountCents: 500_000n,
        networkFeeCents: 0n,
        serviceFeeCents: 2990n,
        exchangeRate: "5.08",
        usdcAmountAtomic: 978366141n,
        expiresAt: new Date("2030-01-01T00:00:00Z"),
      },
    });
    const order = await tx.topUpOrder.create({
      data: {
        companyId,
        treasuryId,
        quoteId: quote.id,
        providerReference: randomUUID(),
        pixPayload: "SANDBOX",
        paymentExpiresAt: quote.expiresAt,
        idempotencyKey: randomUUID(),
        requestHash: "b".repeat(64),
      },
    });
    return {
      company,
      companyId,
      authUserId,
      membership,
      treasury,
      category,
      budget,
      policy,
      employee,
      account,
      assignment,
      expense,
      evaluation,
      quote,
      order,
    };
  });
}

export type CompanyFixture = Awaited<ReturnType<typeof companyFixture>>;
