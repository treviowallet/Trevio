import { Prisma, type PrismaClient, type Expense } from "../../generated/prisma/client.js";
import type { Environment } from "../../config/env.js";
import type { Transaction } from "../../plugins/database.js";
import { lockMembership, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { lockFinancialRows, retryFinancialOperation } from "../../utils/financial-locks.js";
import { idempotent, payloadHash } from "../../utils/idempotency.js";
import { formatUsdc, parseUsdc } from "../../utils/money.js";
import { systemClock, type Clock } from "../../utils/periods.js";
import { databaseTime } from "../../utils/database-clock.js";
import { evaluateExpense } from "./evaluation.js";
import type { ExpenseCreate, ExpenseList } from "./schemas.js";

export function expenseDto(expense: Expense, pendingReason: string | null = null) {
  return {
    id: expense.id,
    employeeId: expense.employeeId,
    spendingAccountId: expense.spendingAccountId,
    spendingAccountAssignmentId: expense.spendingAccountAssignmentId,
    treasuryId: expense.treasuryId,
    categoryId: expense.categoryId,
    categoryBudgetId: expense.categoryBudgetId,
    amount: formatUsdc(expense.amountAtomic),
    recipientWalletAddress: expense.recipientWalletAddress,
    merchantName: expense.merchantName,
    description: expense.description,
    status: expense.status,
    policyId: expense.policyId,
    policyVersion: expense.policyVersion,
    evaluationId: expense.currentEvaluationId,
    code: expense.declineCode,
    reason: expense.declineReason,
    pendingReason,
    reservedAt: expense.reservedAt?.toISOString() ?? null,
    settledAt: expense.settledAt?.toISOString() ?? null,
    createdAt: expense.createdAt.toISOString(),
    updatedAt: expense.updatedAt.toISOString(),
  };
}

async function ownEmployee(prisma: PrismaClient | Transaction, scope: CompanyScope) {
  if (scope.role === "ADMIN") return undefined;
  const employee = await prisma.employee.findFirst({
    where: { companyId: scope.companyId, authUserId: scope.actorUserId },
  });
  if (!employee)
    throw new ApiError(403, "EMPLOYEE_IDENTITY_REQUIRED", "Employee identity is required");
  return employee.id;
}
const notFound = () => new ApiError(404, "NOT_FOUND", "Expense resource not found");
const pendingStatuses = new Set(["REQUESTED", "APPROVED", "SUBMITTING", "SUBMITTED"]);

export function expenseService(prisma: PrismaClient, env: Environment, clock: Clock = systemClock) {
  const predicate = async (scope: CompanyScope) => ({
    companyId: scope.companyId,
    employeeId: await ownEmployee(prisma, scope),
  });
  async function get(scope: CompanyScope, id: string) {
    const expense = await prisma.expense.findFirst({ where: { ...(await predicate(scope)), id } });
    if (!expense) throw notFound();
    const job = pendingStatuses.has(expense.status)
      ? await prisma.paymentJob.findFirst({ where: { companyId: scope.companyId, expenseId: id } })
      : null;
    return expenseDto(
      expense,
      pendingStatuses.has(expense.status)
        ? (job?.lastError ??
            (expense.status === "APPROVED" ? "QUEUED_FOR_PAYMENT" : "AWAITING_FINALIZED"))
        : null,
    );
  }
  return {
    get,
    async options(
      scope: CompanyScope,
      query: { limit: number; accountCursor?: string; categoryCursor?: string },
    ) {
      const employeeId = await ownEmployee(prisma, scope);
      const [accounts, categories] = await Promise.all([
        prisma.spendingAccount.findMany({
          where: {
            companyId: scope.companyId,
            employeeId,
            status: "ACTIVE",
            employee: { status: "ACTIVE" },
            ...(query.accountCursor ? { id: { gt: query.accountCursor } } : {}),
          },
          select: {
            id: true,
            name: true,
            employeeId: true,
            treasuryId: true,
            treasury: { select: { network: true, name: true } },
          },
          orderBy: { id: "asc" },
          take: query.limit + 1,
        }),
        prisma.category.findMany({
          where: {
            companyId: scope.companyId,
            status: "ACTIVE",
            ...(query.categoryCursor ? { id: { gt: query.categoryCursor } } : {}),
          },
          select: { id: true, name: true },
          orderBy: { id: "asc" },
          take: query.limit + 1,
        }),
      ]);
      return {
        accounts: accounts.slice(0, query.limit).map(({ treasury, ...account }) => ({
          ...account,
          network: treasury.network,
          treasuryName: treasury.name,
        })),
        categories: categories.slice(0, query.limit),
        nextAccountCursor: accounts.length > query.limit ? accounts[query.limit - 1]!.id : null,
        nextCategoryCursor:
          categories.length > query.limit ? categories[query.limit - 1]!.id : null,
      };
    },
    async create(scope: CompanyScope, key: string, input: ExpenseCreate) {
      const employeeId = await ownEmployee(prisma, scope);
      const account = await prisma.spendingAccount.findFirst({
        where: { companyId: scope.companyId, id: input.spendingAccountId, employeeId },
      });
      if (!account || !account.activeAssignmentId) throw notFound();
      const normalized = { ...input, amount: formatUsdc(parseUsdc(input.amount)) };
      return retryFinancialOperation(() =>
        idempotent(
          prisma,
          { ...scope, employeeId: account.employeeId },
          "EXPENSE_CREATE",
          key,
          normalized,
          async (tx) => {
            const budget = await tx.categoryBudget.findFirst({
              where: {
                companyId: scope.companyId,
                treasuryId: account.treasuryId,
                categoryId: input.categoryId,
              },
            });
            if (!budget) throw notFound();
            await lockFinancialRows(tx, {
              companyId: scope.companyId,
              treasuryIds: [account.treasuryId],
              employeeIds: [account.employeeId],
              budgetIds: [budget.id],
            });
            await lockMembership(tx, scope);
            const current = await tx.spendingAccount.findFirst({
              where: { companyId: scope.companyId, id: account.id, employeeId: account.employeeId },
            });
            const employee = await tx.employee.findFirst({
              where: { companyId: scope.companyId, id: account.employeeId },
            });
            if (
              !current ||
              !employee ||
              (scope.role === "EMPLOYEE" && employee.authUserId !== scope.actorUserId)
            )
              throw notFound();
            if (
              current.treasuryId !== account.treasuryId ||
              current.activeAssignmentId !== account.activeAssignmentId
            )
              throw new ApiError(
                409,
                "ACCOUNT_ASSIGNMENT_CHANGED",
                "Account assignment changed; retry the request",
              );
            const assignment = await tx.spendingAccountAssignment.findFirst({
              where: {
                companyId: scope.companyId,
                id: current.activeAssignmentId!,
                spendingAccountId: current.id,
                employeeId: employee.id,
                treasuryId: current.treasuryId,
              },
            });
            if (!assignment) throw notFound();
            await tx.$queryRaw`SELECT id FROM trevio.categories WHERE company_id=${scope.companyId}::uuid AND id=${input.categoryId}::uuid FOR SHARE`;
            const category = await tx.category.findFirst({
              where: { companyId: scope.companyId, id: input.categoryId },
            });
            const lockedBudget = await tx.categoryBudget.findFirst({
              where: {
                companyId: scope.companyId,
                id: budget.id,
                treasuryId: current.treasuryId,
                categoryId: input.categoryId,
              },
            });
            const treasury = await tx.treasury.findFirst({
              where: { companyId: scope.companyId, id: current.treasuryId },
            });
            const company = await tx.company.findUniqueOrThrow({ where: { id: scope.companyId } });
            if (!category || !lockedBudget || !treasury) throw notFound();
            if (treasury.network !== env.SOLANA_NETWORK || treasury.tokenMint !== env.USDC_MINT)
              throw new ApiError(
                409,
                "SOLANA_NETWORK_MISMATCH",
                "Treasury does not match the runtime network",
              );
            const now = clock();
            const amountAtomic = parseUsdc(normalized.amount);
            const evaluated = await evaluateExpense(
              tx,
              {
                employee,
                account: current,
                category,
                budget: lockedBudget,
                treasury,
                timezone: company.timezone,
              },
              amountAtomic,
              now,
              env.BALANCE_MAX_AGE_MS,
            );
            const { decision, policy, snapshot, evaluation, period, day, month } = evaluated;
            let expense = await tx.expense.create({
              data: {
                companyId: scope.companyId,
                employeeId: employee.id,
                spendingAccountId: current.id,
                spendingAccountAssignmentId: assignment.id,
                treasuryId: treasury.id,
                categoryId: category.id,
                categoryBudgetId: lockedBudget.id,
                amountAtomic,
                recipientWalletAddress: input.recipientWalletAddress,
                merchantName: input.merchantName,
                description: input.description,
                status: decision.approved ? "APPROVED" : "DECLINED",
                policyId: policy?.id,
                policyVersion: policy?.version,
                policySnapshot: snapshot,
                policyEvaluation: evaluation,
                idempotencyKey: key,
                requestHash: payloadHash(normalized),
                declineCode: decision.approved ? null : decision.code,
                declineReason: decision.approved
                  ? null
                  : decision.code.toLowerCase().replaceAll("_", " "),
                reservedAt: decision.approved ? now : null,
                policyPeriodStart: period.start,
                policyPeriodEnd: period.end,
                dailyPeriodStart: day.start,
                dailyPeriodEnd: day.end,
                budgetPeriodStart: month.start,
                budgetPeriodEnd: month.end,
              },
            });
            const history = await tx.expenseEvaluation.create({
              data: {
                companyId: scope.companyId,
                expenseId: expense.id,
                version: 1,
                policyId: policy?.id,
                policyVersion: policy?.version,
                policySnapshot: snapshot,
                evaluation,
                approved: decision.approved,
                evaluatedAt: now,
              },
            });
            expense = await tx.expense.update({
              where: { id: expense.id },
              data: { currentEvaluationId: history.id },
            });
            if (decision.approved) {
              await tx.expenseReservation.create({
                data: {
                  companyId: scope.companyId,
                  expenseId: expense.id,
                  employeeId: employee.id,
                  treasuryId: treasury.id,
                  categoryBudgetId: lockedBudget.id,
                  amountAtomic,
                  policyPeriodStart: period.start,
                  policyPeriodEnd: period.end,
                  dailyPeriodStart: day.start,
                  dailyPeriodEnd: day.end!,
                  budgetPeriodStart: month.start,
                  budgetPeriodEnd: month.end!,
                },
              });
              await tx.paymentJob.create({
                data: {
                  companyId: scope.companyId,
                  expenseId: expense.id,
                  nextRunAt: await databaseTime(tx),
                },
              });
            }
            await tx.auditEvent.create({
              data: {
                companyId: scope.companyId,
                actorUserId: scope.actorUserId,
                action: decision.approved ? "EXPENSE_APPROVED" : "EXPENSE_DECLINED",
                entityType: "Expense",
                entityId: expense.id,
                after: { evaluationId: history.id, code: decision.code },
              },
            });
            return {
              resourceId: expense.id,
              responseStatus: decision.approved ? 202 : 422,
              response: expenseDto(expense, decision.approved ? "QUEUED_FOR_PAYMENT" : null),
            };
          },
        ),
      );
    },
    async list(scope: CompanyScope, query: ExpenseList) {
      const base = await predicate(scope);
      if (base.employeeId && query.employeeId && base.employeeId !== query.employeeId)
        throw notFound();
      const where = {
        ...base,
        ...(query.employeeId ? { employeeId: query.employeeId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.treasuryId ? { treasuryId: query.treasuryId } : {}),
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      };
      return prisma.$transaction(
        async (tx) => {
          for (const [model, id] of [
            ["employee", query.employeeId],
            ["treasury", query.treasuryId],
            ["category", query.categoryId],
          ] as const) {
            if (!id) continue;
            const scoped = { where: { companyId: scope.companyId, id } };
            const row =
              model === "employee"
                ? await tx.employee.findFirst(scoped)
                : model === "treasury"
                  ? await tx.treasury.findFirst(scoped)
                  : await tx.category.findFirst(scoped);
            if (!row) throw notFound();
          }
          if (query.cursor) {
            if (!(await tx.expense.findFirst({ where: { ...where, id: query.cursor } })))
              throw notFound();
          }
          const ids = (
            await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
            SELECT id FROM trevio.expenses WHERE company_id=${scope.companyId}::uuid
            ${where.employeeId ? Prisma.sql`AND employee_id=${where.employeeId}::uuid` : Prisma.empty}
            ${query.treasuryId ? Prisma.sql`AND treasury_id=${query.treasuryId}::uuid` : Prisma.empty}
            ${query.categoryId ? Prisma.sql`AND category_id=${query.categoryId}::uuid` : Prisma.empty}
            ${query.status ? Prisma.sql`AND status=${query.status}::trevio."ExpenseStatus"` : Prisma.empty}
            ${query.cursor ? Prisma.sql`AND (created_at,id)<(SELECT created_at,id FROM trevio.expenses WHERE company_id=${scope.companyId}::uuid AND id=${query.cursor}::uuid)` : Prisma.empty}
            ORDER BY created_at DESC,id DESC LIMIT ${query.limit + 1}
          `)
          ).map((row) => row.id);
          const rows = await tx.expense.findMany({
            where: { ...where, id: { in: ids } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: query.limit + 1,
            include: { paymentJob_expense_rows: { select: { lastError: true } } },
          });
          return {
            items: rows
              .slice(0, query.limit)
              .map((row) =>
                expenseDto(
                  row,
                  pendingStatuses.has(row.status)
                    ? (row.paymentJob_expense_rows[0]?.lastError ??
                        (row.status === "APPROVED" ? "QUEUED_FOR_PAYMENT" : "AWAITING_FINALIZED"))
                    : null,
                ),
              ),
            nextCursor: rows.length > query.limit ? rows[query.limit - 1].id : null,
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
  };
}
