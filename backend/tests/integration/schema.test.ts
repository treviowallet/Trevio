import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createDatabase } from "../../src/plugins/database.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture, type CompanyFixture } from "../support/fixtures.js";

const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
const db = database.prisma;
let a: CompanyFixture;
let b: CompanyFixture;
before(async () => {
  a = await companyFixture(db);
  b = await companyFixture(db);
});
after(() => database.close());

async function rejected(sql: string, values: unknown[], code: string) {
  await assert.rejects(database.pool.query(sql, values), (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

test("membership, employee email and spending account are unique within a company", async () => {
  await rejected(
    "INSERT INTO trevio.memberships(company_id,auth_user_id,role) VALUES($1,$2,'EMPLOYEE')",
    [a.companyId, a.authUserId],
    "23505",
  );
  await rejected(
    "INSERT INTO trevio.employees(company_id,name,email) VALUES($1,'Duplicate',$2)",
    [a.companyId, a.employee.email],
    "23505",
  );
  await rejected(
    "INSERT INTO trevio.employees(company_id,name,email) VALUES($1,'Invalid',' Employee@Example.test ')",
    [a.companyId],
    "23514",
  );
  await rejected(
    "INSERT INTO trevio.spending_accounts(company_id,employee_id,treasury_id,name) VALUES($1,$2,$3,'Duplicate')",
    [a.companyId, a.employee.id, a.treasury.id],
    "23505",
  );
  assert.notEqual(a.employee.id, b.employee.id); // Same normalized email allowed in another company.
});

test("invitations and policy assignments cannot cross company boundaries", async () => {
  await rejected(
    "INSERT INTO trevio.invitations(company_id,employee_id,email,token_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '1 day')",
    [a.companyId, b.employee.id, b.employee.email, "d".repeat(64)],
    "23503",
  );
  await rejected(
    "UPDATE trevio.employees SET active_policy_id=$1 WHERE id=$2",
    [b.policy.id, a.employee.id],
    "23503",
  );
  const invitation = {
    companyId: a.companyId,
    employeeId: a.employee.id,
    email: a.employee.email,
    tokenHash: randomUUID().replaceAll("-", "").repeat(2),
    expiresAt: new Date("2030-01-01Z"),
  };
  await db.invitation.create({ data: invitation });
  await assert.rejects(db.invitation.create({ data: invitation }), { code: "P2002" });
});

test("budgets have a unique category/treasury pair and monetary checks", async () => {
  await rejected(
    "INSERT INTO trevio.category_budgets(company_id,category_id,treasury_id) VALUES($1,$2,$3)",
    [a.companyId, a.category.id, a.treasury.id],
    "23505",
  );
  await rejected(
    "INSERT INTO trevio.category_budgets(company_id,category_id,treasury_id) VALUES($1,$2,$3)",
    [a.companyId, b.category.id, a.treasury.id],
    "23503",
  );
  await rejected(
    "UPDATE trevio.category_budgets SET monthly_limit_atomic=-1 WHERE id=$1",
    [a.budget.id],
    "23514",
  );
  await rejected(
    "UPDATE trevio.spending_policies SET period_limit_atomic=9223372036854775807,overage_allowance_atomic=1 WHERE id=$1",
    [a.policy.id],
    "23514",
  );
  await rejected(
    "INSERT INTO trevio.policy_categories(company_id,policy_id,category_id) VALUES($1,$2,$3)",
    [a.companyId, a.policy.id, b.category.id],
    "23503",
  );
});

test("signers, balance observations and period transitions belong to one company", async () => {
  await rejected(
    "INSERT INTO trevio.treasury_balance_observations(company_id,treasury_id,amount_atomic,slot,observed_at,status,attempt_version) VALUES($1,$2,100,1,now(),'RECONCILED',0)",
    [a.companyId, b.treasury.id],
    "23503",
  );
  await rejected(
    "INSERT INTO trevio.treasury_balance_observations(company_id,treasury_id,amount_atomic,slot,observed_at,status,attempt_version) VALUES($1,$2,-1,1,now(),'RECONCILED',0)",
    [a.companyId, a.treasury.id],
    "23514",
  );
  await rejected(
    "UPDATE trevio.treasuries SET signer_reference=$1 WHERE id=$2",
    [randomUUID(), a.treasury.id],
    "23503",
  );
  await rejected(
    "INSERT INTO trevio.employee_period_transitions(company_id,employee_id,from_period_type,to_period_type,source_period_start,target_period_start,effective_at) VALUES($1,$2,'MONTHLY','WEEKLY',now(),now(),now())",
    [a.companyId, b.employee.id],
    "23503",
  );
});

test("expense assignment, employee, budget, category and treasury agree even in direct SQL", async () => {
  const sql =
    "INSERT INTO trevio.expenses(company_id,employee_id,spending_account_id,spending_account_assignment_id,treasury_id,category_id,category_budget_id,amount_atomic,recipient_wallet_address,idempotency_key,request_hash) VALUES($1,$2,$3,$4,$5,$6,$7,100,'recipient',$8,$9)";
  const valid = [
    a.companyId,
    a.employee.id,
    a.account.id,
    a.assignment.id,
    a.treasury.id,
    a.category.id,
    a.budget.id,
    randomUUID(),
    "c".repeat(64),
  ];
  for (const [index, id] of [
    [1, b.employee.id],
    [2, b.account.id],
    [3, b.assignment.id],
    [4, b.treasury.id],
    [5, b.category.id],
    [6, b.budget.id],
  ] as const) {
    const invalid = [...valid];
    invalid[index] = id;
    await rejected(sql, invalid, "23503");
  }
  const otherCategory = await db.category.create({
    data: { companyId: a.companyId, name: "Other", normalizedName: "other" },
  });
  const mismatch = [...valid];
  mismatch[5] = otherCategory.id;
  await rejected(sql, mismatch, "23503");
  await rejected(
    "UPDATE trevio.expenses SET current_evaluation_id=$1 WHERE id=$2",
    [b.evaluation.id, a.expense.id],
    "23503",
  );
});

test("one reservation per expense, exact amount and consistent reservation owner", async () => {
  const sql =
    "INSERT INTO trevio.expense_reservations(company_id,expense_id,employee_id,treasury_id,category_budget_id,amount_atomic,policy_period_start,daily_period_start,daily_period_end,budget_period_start,budget_period_end) VALUES($1,$2,$3,$4,$5,$6,'2026-10-01Z','2026-10-07Z','2026-10-08Z','2026-10-01Z','2026-11-01Z')";
  const values = [a.companyId, a.expense.id, a.employee.id, a.treasury.id, a.budget.id, "1000000"];
  await rejected(sql, [...values.slice(0, 5), "1"], "23514");
  const mismatch = [...values];
  mismatch[2] = b.employee.id;
  await rejected(sql, mismatch, "23503");
  await database.pool.query(sql, values);
  await rejected(sql, values, "23505");
});

test("jobs have one owner, one job per owner and paired leases", async () => {
  await rejected("INSERT INTO trevio.payment_jobs(company_id) VALUES($1)", [a.companyId], "23514");
  await rejected(
    "INSERT INTO trevio.payment_jobs(company_id,expense_id,top_up_order_id) VALUES($1,$2,$3)",
    [a.companyId, a.expense.id, a.order.id],
    "23514",
  );
  await rejected(
    "INSERT INTO trevio.payment_jobs(company_id,expense_id,lease_token) VALUES($1,$2,$3)",
    [a.companyId, a.expense.id, randomUUID()],
    "23514",
  );
  await db.paymentJob.create({ data: { companyId: a.companyId, expenseId: a.expense.id } });
  await assert.rejects(
    db.paymentJob.create({ data: { companyId: a.companyId, expenseId: a.expense.id } }),
    { code: "P2002" },
  );
});

test("attempts enforce signature, active attempt and owner treasury uniqueness", async () => {
  const data = {
    companyId: a.companyId,
    treasuryId: a.treasury.id,
    expenseId: a.expense.id,
    kind: "EXPENSE_PAYMENT" as const,
    tokenMint: a.treasury.tokenMint,
    signature: randomUUID(),
    signedTransaction: "fixture-bytes",
    recentBlockhash: "fixture-blockhash",
    lastValidBlockHeight: 10n,
    sourceWalletAddress: a.treasury.walletAddress,
    destinationWalletAddress: "recipient",
    amountAtomic: a.expense.amountAtomic,
  };
  const attempt = await db.blockchainTransaction.create({ data });
  await assert.rejects(
    db.blockchainTransaction.create({ data: { ...data, signature: randomUUID() } }),
    { code: "P2002" },
  );
  await db.blockchainTransaction.update({ where: { id: attempt.id }, data: { status: "EXPIRED" } });
  await assert.rejects(db.blockchainTransaction.create({ data }), { code: "P2002" });
  await rejected(
    "INSERT INTO trevio.blockchain_transactions(company_id,treasury_id,expense_id,kind,token_mint,signature,signed_transaction,recent_blockhash,last_valid_block_height,source_wallet_address,destination_wallet_address,amount_atomic) VALUES($1,$2,$3,'EXPENSE_PAYMENT',$4,$5,'bytes','block',10,'source','destination',1)",
    [a.companyId, b.treasury.id, a.expense.id, a.treasury.tokenMint, randomUUID()],
    "23503",
  );
  const next = await db.blockchainTransaction.create({
    data: { ...data, signature: randomUUID() },
  });
  assert.notEqual(next.id, attempt.id);
});

test("quote/order/event/idempotency/outbox uniqueness preserves operation scope", async () => {
  await assert.rejects(
    db.topUpOrder.create({
      data: {
        companyId: a.companyId,
        treasuryId: a.treasury.id,
        quoteId: a.quote.id,
        providerReference: randomUUID(),
        pixPayload: "SANDBOX",
        paymentExpiresAt: a.quote.expiresAt,
        idempotencyKey: randomUUID(),
        requestHash: "f".repeat(64),
      },
    }),
    { code: "P2002" },
  );
  const event = {
    companyId: a.companyId,
    topUpOrderId: a.order.id,
    eventId: randomUUID(),
    requestHash: "e".repeat(64),
    payload: {},
    status: "PROCESSED" as const,
  };
  await db.sandboxEvent.create({ data: event });
  await assert.rejects(db.sandboxEvent.create({ data: event }), { code: "P2002" });
  const record = {
    companyId: a.companyId,
    operation: "fixture",
    key: "key",
    requestHash: "f".repeat(64),
    actorUserId: a.authUserId,
    responseStatus: 201,
    response: {},
  };
  await db.idempotencyRecord.create({ data: record });
  await assert.rejects(db.idempotencyRecord.create({ data: record }), { code: "P2002" });
  await db.idempotencyRecord.create({ data: { ...record, companyId: b.companyId } });
  await db.idempotencyRecord.create({ data: { ...record, operation: "other-fixture" } });
  const message = {
    companyId: a.companyId,
    kind: "TREASURY_SYNC" as const,
    deduplicationKey: "fixture",
    payload: {},
  };
  await db.outboxMessage.create({ data: message });
  await assert.rejects(db.outboxMessage.create({ data: message }), { code: "P2002" });
});

test("audit, evaluations and assignments are immutable; authorized payment fields stay fixed", async () => {
  const audit = await db.auditEvent.create({
    data: {
      companyId: a.companyId,
      action: "fixture",
      entityType: "Expense",
      entityId: a.expense.id,
    },
  });
  for (const [table, id] of [
    ["audit_events", audit.id],
    ["expense_evaluations", a.evaluation.id],
    ["spending_account_assignments", a.assignment.id],
  ]) {
    await rejected(`UPDATE trevio.${table} SET id=id WHERE id=$1`, [id], "55000");
    await rejected(`DELETE FROM trevio.${table} WHERE id=$1`, [id], "55000");
  }
  await rejected("UPDATE trevio.expenses SET amount_atomic=2 WHERE id=$1", [a.expense.id], "55000");
  await rejected("DELETE FROM trevio.companies WHERE id=$1", [a.companyId], "23503");
});

test("reassigning an account keeps the expense historical treasury valid", async () => {
  const other = await companyFixture(db);
  const newTreasury = await db.$transaction(async (tx) => {
    const id = randomUUID();
    const reference = `fixture:${id}`;
    const treasury = await tx.treasury.create({
      data: {
        id,
        companyId: other.companyId,
        name: "Second",
        walletAddress: randomUUID(),
        tokenMint: other.treasury.tokenMint,
        signerReference: reference,
      },
    });
    await tx.treasurySigner.create({
      data: { companyId: other.companyId, treasuryId: id, reference, encryptedEnvelope: {} },
    });
    return treasury;
  });
  const assignment = await db.spendingAccountAssignment.create({
    data: {
      companyId: other.companyId,
      employeeId: other.employee.id,
      spendingAccountId: other.account.id,
      treasuryId: newTreasury.id,
      revision: 2,
    },
  });
  await db.spendingAccount.update({
    where: { id: other.account.id },
    data: { treasuryId: newTreasury.id, activeAssignmentId: assignment.id },
  });
  const oldExpense = await db.expense.findUniqueOrThrow({ where: { id: other.expense.id } });
  assert.equal(oldExpense.treasuryId, other.treasury.id);
  assert.equal(oldExpense.spendingAccountAssignmentId, other.assignment.id);
});
