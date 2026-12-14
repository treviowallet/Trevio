import type {
  Employee,
  SpendingAccount,
  Category,
  CategoryBudget,
  Treasury,
} from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { formatUsdc, formatUsdcTotal } from "../../utils/money.js";
import { dailyPeriod, policyPeriod, periodJson } from "../../utils/periods.js";
import { employeeConsumption } from "../policies/consumption.js";
import { evaluateSpendingRules } from "../policies/evaluation.js";
import { treasuryAllocation, budgetAccounting } from "../category-budgets/accounting.js";
import { requireUsableBalance } from "../treasuries/observations.js";

export type AuthorizationResources = {
  employee: Employee;
  account: SpendingAccount;
  category: Category;
  budget: CategoryBudget;
  treasury: Treasury;
  timezone: string;
};

// Caller holds Company/Treasury/Employee/Budget and category/policy share locks.
export async function evaluateExpense(
  tx: Transaction,
  resources: AuthorizationResources,
  amount: bigint,
  now: Date,
  balanceMaxAgeMs: number,
) {
  const { employee, account, category, budget, treasury, timezone } = resources;
  if (employee.activePolicyId)
    await tx.$queryRaw`SELECT id FROM trevio.spending_policies WHERE company_id=${employee.companyId}::uuid AND id=${employee.activePolicyId}::uuid FOR SHARE`;
  const policy = employee.activePolicyId
    ? await tx.spendingPolicy.findFirst({
        where: { companyId: employee.companyId, id: employee.activePolicyId },
        include: { policyCategory_policy_rows: true },
      })
    : null;
  const month = policyPeriod("MONTHLY", timezone, () => now);
  const consumption = policy
    ? await employeeConsumption(tx, employee, policy, timezone, now)
    : {
        period: month,
        day: dailyPeriod(timezone, () => now),
        windows: [month],
        committed: 0n,
        dailyCommitted: 0n,
      };
  const observation =
    treasury.status === "ACTIVE"
      ? await requireUsableBalance(tx, treasury, now, balanceMaxAgeMs)
      : null;
  const accounting = observation
    ? await treasuryAllocation(
        tx,
        { companyId: employee.companyId, treasuryId: treasury.id },
        month,
        observation,
      )
    : null;
  const totals = (
    accounting ??
    (await budgetAccounting(tx, { companyId: employee.companyId, treasuryId: treasury.id }, month))
  ).totals.get(budget.id)!;
  const remaining =
    budget.monthlyLimitAtomic === null
      ? null
      : budget.monthlyLimitAtomic - totals.spent - totals.reserved;
  const allowedCategoryIds = policy?.policyCategory_policy_rows.map((row) => row.categoryId) ?? [];
  const decision = evaluateSpendingRules({
    amountAtomic: amount,
    employeeActive: employee.status === "ACTIVE",
    accountActive: account.status === "ACTIVE",
    treasuryOperational: treasury.status === "ACTIVE",
    categoryActive: category.status === "ACTIVE",
    categoryId: category.id,
    policy: policy ? { ...policy, allowedCategoryIds } : null,
    committed: consumption.committed,
    dailyCommitted: consumption.dailyCommitted,
    budget: { active: budget.status === "ACTIVE", remaining },
    treasuryAvailable: accounting?.availableToSpend ?? 0n,
    unallocatedAvailable: accounting?.availableToAllocate ?? 0n,
    allocationDeficit: accounting?.fundingRequired ?? 0n,
  });
  const snapshot = policy
    ? {
        id: policy.id,
        version: policy.version,
        status: policy.status,
        periodType: policy.periodType,
        periodLimit: formatUsdc(policy.periodLimitAtomic),
        overageAllowance: formatUsdc(policy.overageAllowanceAtomic),
        singleTransactionLimit:
          policy.singleTransactionLimitAtomic === null
            ? null
            : formatUsdc(policy.singleTransactionLimitAtomic),
        dailyLimit: policy.dailyLimitAtomic === null ? null : formatUsdc(policy.dailyLimitAtomic),
        allowedCategoryIds,
      }
    : { status: "MISSING" };
  const evaluation = {
    approved: decision.approved,
    code: decision.code,
    evaluatedAt: now.toISOString(),
    amount: formatUsdc(amount),
    employeeAuthorizationEpoch: employee.authorizationEpoch,
    assignmentId: account.activeAssignmentId,
    timezone,
    policyPeriod: periodJson(consumption.period),
    dailyPeriod: periodJson(consumption.day),
    consumptionWindows: consumption.windows.map(periodJson),
    committed: formatUsdcTotal(consumption.committed),
    dailyCommitted: formatUsdcTotal(consumption.dailyCommitted),
    budget: {
      id: budget.id,
      status: budget.status,
      monthlyLimit:
        budget.monthlyLimitAtomic === null ? null : formatUsdc(budget.monthlyLimitAtomic),
      spent: formatUsdcTotal(totals.spent),
      reserved: formatUsdcTotal(totals.reserved),
      period: periodJson(month),
      remaining: remaining === null ? null : formatUsdcTotal(remaining < 0n ? 0n : remaining),
    },
    treasury: {
      id: treasury.id,
      status: treasury.status,
      attemptVersion: treasury.attemptVersion,
      balance: observation ? formatUsdc(observation.amountAtomic) : null,
      slot: observation?.slot.toString() ?? null,
      observedAt: observation?.observedAt.toISOString() ?? null,
      availableToSpend: formatUsdcTotal(accounting?.availableToSpend ?? 0n),
      availableToAllocate: formatUsdcTotal(accounting?.availableToAllocate ?? 0n),
      fundingRequired: formatUsdcTotal(accounting?.fundingRequired ?? 0n),
    },
  };
  return {
    decision,
    snapshot,
    evaluation,
    policy,
    period: consumption.period,
    day: consumption.day,
    month,
  };
}
