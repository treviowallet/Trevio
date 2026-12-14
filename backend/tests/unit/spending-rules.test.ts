import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateSpendingRules,
  type SpendingRuleInput,
} from "../../src/modules/policies/evaluation.js";
import { MAX_ATOMIC, formatUsdcTotal } from "../../src/utils/money.js";

const usdc = (value: number) => BigInt(value) * 1_000_000n;
function input(): SpendingRuleInput {
  return {
    amountAtomic: usdc(800),
    employeeActive: true,
    accountActive: true,
    treasuryOperational: true,
    categoryActive: true,
    categoryId: "software",
    policy: {
      status: "ACTIVE",
      periodLimitAtomic: usdc(10000),
      overageAllowanceAtomic: usdc(1000),
      singleTransactionLimitAtomic: null,
      dailyLimitAtomic: null,
      allowedCategoryIds: ["software"],
    },
    committed: usdc(9800),
    dailyCommitted: 0n,
    budget: { active: true, remaining: usdc(5000) },
    treasuryAvailable: usdc(20000),
    unallocatedAvailable: usdc(10000),
    allocationDeficit: 0n,
  };
}
test("period margin is cumulative: 9800 + 800 passes but another 500 exceeds 11000; no per-payment reset", () => {
  const first = input();
  assert.equal(evaluateSpendingRules(first).approved, true);
  assert.deepEqual(
    evaluateSpendingRules({
      ...first,
      committed: first.committed + first.amountAtomic,
      amountAtomic: usdc(500),
    }),
    { approved: false, code: "PERIOD_LIMIT_EXCEEDED" },
  );
});
test("margin cannot increase daily, single payment, category budget or Treasury funds, nor replace missing/inactive policy", () => {
  const base = input();
  const rule = base.policy!;
  for (const [change, code] of [
    [{ policy: null }, "POLICY_MISSING"],
    [{ policy: { ...rule, status: "INACTIVE" } }, "POLICY_INACTIVE"],
    [{ policy: { ...rule, allowedCategoryIds: [] } }, "CATEGORY_NOT_ALLOWED"],
    [
      { policy: { ...rule, singleTransactionLimitAtomic: usdc(700) } },
      "SINGLE_TRANSACTION_LIMIT_EXCEEDED",
    ],
    [
      { policy: { ...rule, dailyLimitAtomic: usdc(1000) }, dailyCommitted: usdc(300) },
      "DAILY_LIMIT_EXCEEDED",
    ],
    [{ budget: { active: true, remaining: usdc(500) } }, "CATEGORY_BUDGET_INSUFFICIENT"],
    [{ budget: { active: false, remaining: usdc(5000) } }, "CATEGORY_BUDGET_INACTIVE"],
    [{ treasuryAvailable: usdc(700) }, "TREASURY_INSUFFICIENT_FUNDS"],
    [
      { budget: { active: true, remaining: null }, unallocatedAvailable: usdc(700) },
      "TREASURY_INSUFFICIENT_FUNDS",
    ],
    [{ allocationDeficit: 1n }, "TREASURY_ALLOCATION_DEFICIT"],
    [{ categoryActive: false }, "CATEGORY_INACTIVE"],
    [{ employeeActive: false }, "EMPLOYEE_INACTIVE"],
    [{ accountActive: false }, "SPENDING_ACCOUNT_INACTIVE"],
    [{ treasuryOperational: false }, "TREASURY_NOT_OPERATIONAL"],
  ] satisfies [Partial<SpendingRuleInput>, string][])
    assert.equal(evaluateSpendingRules({ ...base, ...change }).code, code);
});
test("aggregated USDC totals retain precision beyond one BIGINT row without accepting negative money", () => {
  assert.equal(formatUsdcTotal(MAX_ATOMIC * 2n), "18446744073709.551614");
  assert.throws(() => formatUsdcTotal(-1n));
});
