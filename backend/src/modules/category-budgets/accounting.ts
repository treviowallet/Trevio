import type {
  CategoryBudget,
  Prisma,
  TreasuryBalanceObservation,
} from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { ApiError } from "../../plugins/errors.js";
import { formatUsdc, formatUsdcTotal, parseUsdc } from "../../utils/money.js";
import type { Period } from "../../utils/periods.js";
import type { TreasuryScope } from "../treasuries/observations.js";

const floorZero = (value: bigint) => (value < 0n ? 0n : value);
export type BudgetTotals = { spent: bigint; reserved: bigint; oldPending: bigint };
export async function budgetAccounting(tx: Transaction, scope: TreasuryScope, month: Period) {
  const budgets = await tx.categoryBudget.findMany({
    where: { companyId: scope.companyId, treasuryId: scope.treasuryId },
  });
  const reservations = await tx.expenseReservation.findMany({
    where: {
      companyId: scope.companyId,
      treasuryId: scope.treasuryId,
      status: { in: ["ACTIVE", "CONSUMED"] },
    },
    include: { expense: { select: { status: true } } },
  });
  const totals = new Map<string, BudgetTotals>(
    budgets.map((budget) => [budget.id, { spent: 0n, reserved: 0n, oldPending: 0n }]),
  );
  for (const row of reservations) {
    const total = totals.get(row.categoryBudgetId)!;
    const current =
      row.budgetPeriodStart.getTime() === month.start.getTime() &&
      row.budgetPeriodEnd.getTime() === month.end?.getTime();
    if (current && row.status === "CONSUMED" && row.expense.status === "CONFIRMED")
      total.spent += row.amountAtomic;
    if (row.status === "ACTIVE") {
      if (current) total.reserved += row.amountAtomic;
      else total.oldPending += row.amountAtomic;
    }
  }
  return { budgets, reservations, totals };
}

// Only the immutable first authorization evaluation classifies a historical allocation.
function originalFinite(evaluation: Prisma.JsonValue): boolean {
  if (!evaluation || typeof evaluation !== "object" || Array.isArray(evaluation))
    throw new ApiError(
      409,
      "FINANCIAL_HISTORY_REVIEW_REQUIRED",
      "Historical budget authorization needs review",
    );
  const budget = evaluation.budget;
  if (
    !budget ||
    typeof budget !== "object" ||
    Array.isArray(budget) ||
    !Object.hasOwn(budget, "monthlyLimit")
  )
    throw new ApiError(
      409,
      "FINANCIAL_HISTORY_REVIEW_REQUIRED",
      "Historical budget authorization needs review",
    );
  if (budget.monthlyLimit === null) return false;
  if (typeof budget.monthlyLimit !== "string")
    throw new ApiError(
      409,
      "FINANCIAL_HISTORY_REVIEW_REQUIRED",
      "Historical budget authorization needs review",
    );
  parseUsdc(budget.monthlyLimit, true);
  return true;
}

export async function treasuryAllocation(
  tx: Transaction,
  scope: TreasuryScope,
  month: Period,
  observation: TreasuryBalanceObservation,
) {
  const accounting = await budgetAccounting(tx, scope, month);
  const confirmed = await tx.expense.findMany({
    where: { companyId: scope.companyId, treasuryId: scope.treasuryId, status: "CONFIRMED" },
    select: { id: true, amountAtomic: true },
  });
  const reflectedPayments = await tx.blockchainTransaction.findMany({
    where: {
      companyId: scope.companyId,
      treasuryId: scope.treasuryId,
      kind: "EXPENSE_PAYMENT",
      status: "FINALIZED",
      slot: { lte: observation.slot },
    },
    select: { expenseId: true },
  });
  const reflected = new Set(reflectedPayments.map((row) => row.expenseId));
  const confirmedUnreflected = confirmed.reduce(
    (sum, expense) => sum + (reflected.has(expense.id) ? 0n : expense.amountAtomic),
    0n,
  );
  const active = accounting.reservations.filter((row) => row.status === "ACTIVE");
  const activeUnreflected = active.reduce(
    (sum, row) => sum + (reflected.has(row.expenseId) ? 0n : row.amountAtomic),
    0n,
  );
  let allocatedRemaining = 0n;
  let unallocatedReservations = 0n;
  for (const budget of accounting.budgets) {
    if (budget.monthlyLimitAtomic !== null)
      allocatedRemaining += finiteCommitment(
        budget.monthlyLimitAtomic,
        accounting.totals.get(budget.id)!,
      );
  }
  const old = active.filter((row) => row.budgetPeriodStart.getTime() !== month.start.getTime());
  const originals = old.length
    ? await tx.expenseEvaluation.findMany({
        where: {
          companyId: scope.companyId,
          expenseId: { in: old.map((row) => row.expenseId) },
          version: 1,
        },
        select: { expenseId: true, evaluation: true },
      })
    : [];
  const historical = new Map(originals.map((row) => [row.expenseId, row.evaluation]));
  const byId = new Map(accounting.budgets.map((budget) => [budget.id, budget]));
  for (const row of active) {
    const current = row.budgetPeriodStart.getTime() === month.start.getTime();
    const finite = current
      ? byId.get(row.categoryBudgetId)!.monthlyLimitAtomic !== null
      : originalFinite(historical.get(row.expenseId) ?? null);
    if (!current && finite) allocatedRemaining += row.amountAtomic;
    if (!finite) unallocatedReservations += row.amountAtomic;
  }
  const spend = observation.amountAtomic - confirmedUnreflected - activeUnreflected;
  const allocate =
    observation.amountAtomic - confirmedUnreflected - allocatedRemaining - unallocatedReservations;
  return {
    ...accounting,
    balance: observation.amountAtomic,
    confirmedUnreflected,
    activeUnreflected,
    allocatedRemaining,
    unallocatedReservations,
    rawAvailableToSpend: spend,
    rawAvailableToAllocate: allocate,
    availableToSpend: floorZero(spend),
    availableToAllocate: floorZero(allocate),
    fundingRequired: floorZero(-allocate),
  };
}

export function budgetDto(budget: CategoryBudget, totals: BudgetTotals) {
  const remaining =
    budget.monthlyLimitAtomic === null
      ? null
      : budget.monthlyLimitAtomic - totals.spent - totals.reserved;
  const indicator =
    remaining === null
      ? "UNLIMITED"
      : remaining < 0n
        ? "EXCEEDED"
        : remaining === 0n
          ? "AT_LIMIT"
          : (totals.spent + totals.reserved) * 10n >= budget.monthlyLimitAtomic! * 9n
            ? "NEAR_LIMIT"
            : "WITHIN_LIMIT";
  return {
    id: budget.id,
    categoryId: budget.categoryId,
    treasuryId: budget.treasuryId,
    status: budget.status,
    monthlyLimit: budget.monthlyLimitAtomic === null ? null : formatUsdc(budget.monthlyLimitAtomic),
    spentThisPeriod: formatUsdcTotal(totals.spent),
    reservedThisPeriod: formatUsdcTotal(totals.reserved),
    pendingFromPreviousPeriods: formatUsdcTotal(totals.oldPending),
    remaining: remaining === null ? null : formatUsdc(floorZero(remaining)),
    deficit: remaining === null ? "0.000000" : formatUsdcTotal(floorZero(-remaining)),
    indicator,
    createdAt: budget.createdAt.toISOString(),
    updatedAt: budget.updatedAt.toISOString(),
  };
}

export function finiteCommitment(limit: bigint | null, totals: BudgetTotals): bigint {
  const allocation = limit === null ? 0n : floorZero(limit - totals.spent);
  // Keep every pending commitment covered, including a malformed/exceeded legacy ceiling.
  return allocation > totals.reserved ? allocation : totals.reserved;
}
