export type PolicyRules = {
  status: "ACTIVE" | "INACTIVE";
  periodLimitAtomic: bigint;
  overageAllowanceAtomic: bigint;
  singleTransactionLimitAtomic: bigint | null;
  dailyLimitAtomic: bigint | null;
  allowedCategoryIds: string[];
};
export type SpendingRuleInput = {
  amountAtomic: bigint;
  employeeActive: boolean;
  accountActive: boolean;
  treasuryOperational: boolean;
  categoryActive: boolean;
  categoryId: string;
  policy: PolicyRules | null;
  committed: bigint;
  dailyCommitted: bigint;
  budget: { active: boolean; remaining: bigint | null };
  treasuryAvailable: bigint;
  unallocatedAvailable: bigint;
  allocationDeficit: bigint;
};
export function evaluateSpendingRules(input: SpendingRuleInput) {
  const reject = (code: string) => ({ approved: false as const, code });
  if (!input.employeeActive) return reject("EMPLOYEE_INACTIVE");
  if (!input.accountActive) return reject("SPENDING_ACCOUNT_INACTIVE");
  if (!input.treasuryOperational) return reject("TREASURY_NOT_OPERATIONAL");
  if (!input.categoryActive) return reject("CATEGORY_INACTIVE");
  if (!input.policy) return reject("POLICY_MISSING");
  if (input.policy.status !== "ACTIVE") return reject("POLICY_INACTIVE");
  if (!input.policy.allowedCategoryIds.includes(input.categoryId))
    return reject("CATEGORY_NOT_ALLOWED");
  if (
    input.policy.singleTransactionLimitAtomic !== null &&
    input.amountAtomic > input.policy.singleTransactionLimitAtomic
  )
    return reject("SINGLE_TRANSACTION_LIMIT_EXCEEDED");
  if (
    input.policy.dailyLimitAtomic !== null &&
    input.dailyCommitted + input.amountAtomic > input.policy.dailyLimitAtomic
  )
    return reject("DAILY_LIMIT_EXCEEDED");
  if (
    input.committed + input.amountAtomic >
    input.policy.periodLimitAtomic + input.policy.overageAllowanceAtomic
  )
    return reject("PERIOD_LIMIT_EXCEEDED");
  if (!input.budget.active) return reject("CATEGORY_BUDGET_INACTIVE");
  if (input.budget.remaining !== null && input.amountAtomic > input.budget.remaining)
    return reject("CATEGORY_BUDGET_INSUFFICIENT");
  if (input.allocationDeficit > 0n) return reject("TREASURY_ALLOCATION_DEFICIT");
  if (
    input.amountAtomic > input.treasuryAvailable ||
    (input.budget.remaining === null && input.amountAtomic > input.unallocatedAvailable)
  )
    return reject("TREASURY_INSUFFICIENT_FUNDS");
  return { approved: true as const, code: "APPROVED" };
}
