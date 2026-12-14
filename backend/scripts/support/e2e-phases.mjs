import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { parseUsdc } from "../../src/utils/money.ts";

export async function runFinancialPhase({ phase, state, save, request, app, sessions, base }) {
  const worker = () =>
    request(undefined, "POST", "/internal/workers/payments/run", {}, 200, {
      authorization: `Bearer ${process.env.WORKER_SECRET}`,
    });
  async function synchronizedDashboard() {
    for (let i = 0; i < 15; i++) {
      await worker();
      const dashboard = await request("company", "GET", "/dashboard", undefined, 200);
      const treasury = dashboard.treasuries.find((t) => t.id === state.treasuryId);
      if (treasury?.observation.usable) return dashboard;
      await pause(1000);
    }
    throw new Error("E2E_BALANCE_NOT_SYNCHRONIZED");
  }
  async function settledExpense(id) {
    for (let i = 0; i < 20; i++) {
      await worker();
      const expense = await request("employee", "GET", `/expenses/${id}`, undefined, 200);
      if (expense.status === "CONFIRMED") {
        const detail = await request(
          "company",
          "GET",
          `/transactions/EXPENSE_PAYMENT:${id}`,
          undefined,
          200,
        );
        assert.equal(detail.attempts.length, 1);
        assert.equal(detail.attempts[0].status, "FINALIZED");
        assert(detail.attempts[0].slot && expense.settledAt);
        return detail;
      }
      assert(
        !["FAILED", "CANCELLED", "DECLINED"].includes(expense.status),
        `${expense.status}: ${expense.code}`,
      );
      await pause(3000);
    }
    throw new Error("E2E_EXPENSE_NOT_FINALIZED");
  }
  if (phase === "policies") {
    state.originalPolicy ??= await request(
      "company",
      "GET",
      `/policies/${state.policyId}`,
      undefined,
      200,
    );
    state.originalBudget ??= await request(
      "company",
      "GET",
      `/category-budgets/${state.budgetId}`,
      undefined,
      200,
    );
    await save();
    await synchronizedDashboard();
    await request(
      "company",
      "PATCH",
      `/policies/${state.policyId}`,
      {
        periodLimit: "0.000006",
        overageAllowance: "0.000004",
        dailyLimit: null,
        singleTransactionLimit: null,
      },
      200,
    );
    await request(
      "company",
      "PATCH",
      `/category-budgets/${state.budgetId}`,
      { monthlyLimit: state.budgetTestLimit ?? "0.000009" },
      200,
    );
    const recipient = JSON.parse(
      await readFile(process.env.SANDBOX_FUNDING_SIGNER_FILE, "utf8"),
    ).walletAddress;
    state.expenses ??= {};
    if (state.expenses.normal && !state.expenses.normal.transaction) {
      state.expenses.uncertain ??= state.expenses.normal;
      await save();
    }
    state.policyScenario ??= state.expenses.uncertain
      ? { normal: "0.000001", margin: "0.000004", ceiling: "0.000002", budget: "0.000001" }
      : { normal: "0.000004", margin: "0.000004", ceiling: "0.000003", budget: "0.000002" };
    await save();
    const expenseBody = (amount) => ({
      spendingAccountId: state.accountId,
      categoryId: state.categoryId,
      amount,
      recipientWalletAddress: recipient,
      merchantName: "E2E Devnet",
    });
    for (const label of ["normal", "margin"]) {
      await synchronizedDashboard();
      const expense = await request(
        "employee",
        "POST",
        "/expenses",
        expenseBody(state.policyScenario[label]),
        202,
        {
          "idempotency-key": `e2e-development-v2-${label}`,
        },
      );
      state.expenses[label] = { id: expense.id, amount: expense.amount };
      await save();
      state.expenses[label].transaction = await settledExpense(expense.id);
      await save();
    }
    await synchronizedDashboard();
    const ceiling = await request(
      "employee",
      "POST",
      "/expenses",
      expenseBody(state.policyScenario.ceiling),
      422,
      {
        "idempotency-key": "e2e-development-v2-ceiling",
      },
    );
    assert.equal(ceiling.code, "PERIOD_LIMIT_EXCEEDED");
    const budget = await request(
      "employee",
      "POST",
      "/expenses",
      expenseBody(state.policyScenario.budget),
      422,
      {
        "idempotency-key": "e2e-development-v2-budget",
      },
    );
    assert.equal(budget.code, "CATEGORY_BUDGET_INSUFFICIENT");
    state.expenses.ceiling = ceiling;
    state.expenses.budget = budget;
    state.policiesCompletedAt = new Date().toISOString();
    await save();
    return {
      expenses: Object.fromEntries(
        ["normal", "margin"].map((k) => [
          k,
          {
            id: state.expenses[k].id,
            signature: state.expenses[k].transaction.attempts[0].signature,
            status: "FINALIZED",
          },
        ]),
      ),
    };
  }
  if (phase === "topup") {
    assert(state.policiesCompletedAt, "POLICIES_REQUIRED");
    state.topup ??= {};
    if (!state.topup.quote) {
      state.topup.before = await synchronizedDashboard();
      state.topup.quote = await request(
        "company",
        "POST",
        "/topup-quotes",
        { treasuryId: state.treasuryId, fiatAmount: "30.00" },
        201,
      );
      await save();
    }
    state.topup.order ??= await request(
      "company",
      "POST",
      "/topup-orders",
      { quoteId: state.topup.quote.id },
      201,
      { "idempotency-key": "e2e-development-v1-topup" },
    );
    await save();
    const unpaid = await request(
      "company",
      "GET",
      `/topup-orders/${state.topup.order.id}`,
      undefined,
      200,
    );
    if (unpaid.status === "AWAITING_PAYMENT") {
      const beforePayment = await request("company", "GET", "/dashboard", undefined, 200);
      assert.equal(beforePayment.totalBalance, state.topup.before.totalBalance);
      state.topup.event = await request(
        "company",
        "POST",
        `/sandbox/topup-orders/${unpaid.id}/events`,
        { eventId: "e2e-development-v1-payment", type: "PAYMENT_CONFIRMED", fiatAmount: "30.00" },
        200,
      );
      await save();
    }
    for (let i = 0; i < 20; i++) {
      await worker();
      const order = await request("company", "GET", `/topup-orders/${unpaid.id}`, undefined, 200);
      if (order.status === "COMPLETED") {
        assert.equal(order.attempts.length, 1);
        assert.equal(order.attempts[0].status, "FINALIZED");
        assert(order.paidAt && order.settledAt);
        state.topup.final = order;
        break;
      }
      assert.notEqual(order.status, "DELIVERY_FAILED", order.pendingReason ?? "DELIVERY_FAILED");
      await pause(3000);
    }
    assert(state.topup.final, "E2E_TOPUP_NOT_FINALIZED");
    state.topup.after = await synchronizedDashboard();
    const before = state.topup.before.treasuries.find((t) => t.id === state.treasuryId);
    const after = state.topup.after.treasuries.find((t) => t.id === state.treasuryId);
    assert.equal(
      parseUsdc(after.totalBalance, true) - parseUsdc(before.totalBalance, true),
      parseUsdc(state.topup.quote.usdcAmount),
    );
    const transactions = (await request("company", "GET", "/transactions", undefined, 200)).items;
    assert.equal(
      transactions.filter((t) => t.resourceId === unpaid.id && t.kind === "SANDBOX_TOPUP").length,
      1,
    );
    const topupSignature = state.topup.final.attempts[0].signature;
    for (const deposit of transactions.filter((t) => t.kind === "TREASURY_DEPOSIT")) {
      const detail = await request("company", "GET", `/transactions/${deposit.id}`, undefined, 200);
      assert(
        !detail.attempts.some((a) => a.signature === topupSignature),
        "TOPUP_DUPLICATED_AS_DEPOSIT",
      );
    }
    state.topupCompletedAt = new Date().toISOString();
    await save();
    return {
      orderId: unpaid.id,
      signature: topupSignature,
      amount: state.topup.quote.usdcAmount,
      before: before.totalBalance,
      after: after.totalBalance,
    };
  }
  if (phase === "replay") {
    assert(state.topupCompletedAt, "TOPUP_REQUIRED");
    const recipient = JSON.parse(
      await readFile(process.env.SANDBOX_FUNDING_SIGNER_FILE, "utf8"),
    ).walletAddress;
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        request(
          "employee",
          "POST",
          "/expenses",
          {
            spendingAccountId: state.accountId,
            categoryId: state.categoryId,
            amount: state.expenses.normal.amount,
            recipientWalletAddress: recipient,
            merchantName: "E2E Devnet",
          },
          202,
          { "idempotency-key": "e2e-development-v2-normal" },
        ),
      ),
    );
    assert(results.every((r) => r.id === state.expenses.normal.id));
    // Requests are parallel; save the journal once after their results to avoid
    // concurrent file writers. No new signature should be created by this replay.
    const eventResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(
          "company",
          "POST",
          `/sandbox/topup-orders/${state.topup.order.id}/events`,
          {
            eventId: "e2e-development-v1-payment",
            type: "PAYMENT_CONFIRMED",
            fiatAmount: "30.00",
          },
          200,
        ),
      ),
    );
    assert(eventResults.every((r) => r.orderId === state.topup.order.id));
    await Promise.all([worker(), worker()]);
    const restarted = await request(
      "company",
      "GET",
      `/topup-orders/${state.topup.order.id}`,
      undefined,
      200,
    );
    assert.equal(restarted.status, "COMPLETED");
    assert.equal(restarted.paidAt, state.topup.final.paidAt);
    assert.equal(restarted.attempts.length, 1);
    assert.equal(restarted.attempts[0].signature, state.topup.final.attempts[0].signature);
    const expense = await request(
      "company",
      "GET",
      `/transactions/EXPENSE_PAYMENT:${state.expenses.normal.id}`,
      undefined,
      200,
    );
    assert.equal(expense.attempts.length, 1);
    assert.equal(
      expense.attempts[0].signature,
      state.expenses.normal.transaction.attempts[0].signature,
    );
    state.replayCompletedAt = new Date().toISOString();
    await save();
    return { expenseReplays: 8, eventReplays: 4, overlappedRounds: 2, additionalTransfers: 0 };
  }
  if (phase === "security") {
    assert(state.topupCompletedAt, "TOPUP_REQUIRED");
    await request("company", "POST", "/internal/workers/payments/run", {}, 401);
    await request(undefined, "POST", "/internal/workers/payments/run", {}, 401);
    await request(
      "employee",
      "POST",
      "/topup-quotes",
      { treasuryId: state.treasuryId, fiatAmount: "30.00" },
      403,
    );
    await request("employee", "GET", `/topup-orders/${state.topup.order.id}`, undefined, 403);
    const employeeDashboard = await request("employee", "GET", "/dashboard", undefined, 200);
    assert.equal(employeeDashboard.role, "EMPLOYEE");
    assert(!("treasuries" in employeeDashboard));
    const memberships = await app.db.membership.findMany({
      where: {
        authUserId: sessions.employee.user.id,
        status: "ACTIVE",
      },
      select: { companyId: true },
    });
    state.otherCompanyId = memberships.find((m) => m.companyId !== state.companyId)?.companyId;
    assert(state.otherCompanyId, "SECOND_COMPANY_REQUIRED");
    const identity = await request("employee", "GET", "/company", undefined, 200, {
      "x-company-id": state.otherCompanyId,
    });
    assert.notEqual(identity.id, state.companyId);
    for (const path of [
      `/treasuries/${state.treasuryId}`,
      `/employees/${state.employeeId}`,
      `/expenses/${state.expenses.normal.id}`,
      `/transactions/EXPENSE_PAYMENT:${state.expenses.normal.id}`,
    ]) {
      await request("employee", "GET", path, undefined, 404, {
        "x-company-id": state.otherCompanyId,
      });
    }
    const transactions = (
      await request("employee", "GET", "/transactions?kind=EXPENSE_PAYMENT", undefined, 200)
    ).items;
    const response = await fetch(base + "/transactions/export?kind=EXPENSE_PAYMENT", {
      headers: {
        authorization: `Bearer ${sessions.employee.session.access_token}`,
        "x-company-id": state.companyId,
      },
    });
    assert.equal(response.status, 200);
    const csv = await response.text();
    assert.equal(csv.trim().split("\r\n").length - 1, transactions.length);
    for (const item of transactions) assert(csv.includes(item.id));
    state.securityCompletedAt = new Date().toISOString();
    await save();
    return { exportedRows: transactions.length };
  }
  if (phase === "restore") {
    assert(state.securityCompletedAt && state.replayCompletedAt, "VALIDATION_REQUIRED");
    const original = state.originalPolicy;
    await request(
      "company",
      "PATCH",
      `/policies/${state.policyId}`,
      {
        periodLimit: original.periodLimit,
        overageAllowance: original.overageAllowance,
        dailyLimit: original.dailyLimit,
        singleTransactionLimit: original.singleTransactionLimit,
      },
      200,
    );
    for (const budget of [state.originalBudget, state.originalOperatingBudget].filter(Boolean)) {
      await request(
        "company",
        "PATCH",
        `/category-budgets/${budget.id}`,
        { monthlyLimit: budget.monthlyLimit },
        200,
      );
    }
    state.limitsRestoredAt = new Date().toISOString();
    await save();
    return {
      policyRestored: true,
      budgetLimitsRestored: true,
      preservedUncertainReservation: true,
    };
  }
  throw new Error("INVALID_E2E_PHASE");
}
