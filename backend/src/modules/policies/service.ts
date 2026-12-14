import type { PrismaClient, SpendingPolicy } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { requireAdmin, lockMembership, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { jsonObject } from "../../utils/json.js";
import { MAX_ATOMIC, formatUsdc, parseUsdc } from "../../utils/money.js";
import { systemClock, type Clock } from "../../utils/periods.js";
import { recordPeriodTransition } from "./consumption.js";
import type { PolicyCreate, PolicyList, PolicyPatch } from "./schemas.js";

export function policyDto(policy: SpendingPolicy, categoryIds: string[]) {
  return {
    id: policy.id,
    name: policy.name,
    status: policy.status,
    version: policy.version,
    periodType: policy.periodType,
    periodLimit: formatUsdc(policy.periodLimitAtomic),
    overageAllowance: formatUsdc(policy.overageAllowanceAtomic),
    effectivePeriodLimit: formatUsdc(policy.periodLimitAtomic + policy.overageAllowanceAtomic),
    singleTransactionLimit:
      policy.singleTransactionLimitAtomic === null
        ? null
        : formatUsdc(policy.singleTransactionLimitAtomic),
    dailyLimit: policy.dailyLimitAtomic === null ? null : formatUsdc(policy.dailyLimitAtomic),
    allowedCategoryIds: [...categoryIds].sort(),
    createdAt: policy.createdAt.toISOString(),
    updatedAt: policy.updatedAt.toISOString(),
  };
}
export async function validatePolicyCategories(
  tx: Transaction,
  companyId: string,
  categoryIds: string[],
) {
  for (const id of [...categoryIds].sort()) {
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM trevio.categories WHERE company_id=${companyId}::uuid AND id=${id}::uuid FOR SHARE`;
    if (!rows.length) throw new ApiError(404, "NOT_FOUND", "Category not found");
  }
}
export async function createPolicy(tx: Transaction, companyId: string, data: PolicyCreate) {
  await validatePolicyCategories(tx, companyId, data.allowedCategoryIds);
  const policy = await tx.spendingPolicy.create({
    data: {
      companyId,
      name: data.name,
      periodType: data.periodType,
      periodLimitAtomic: parseUsdc(data.periodLimit, true),
      overageAllowanceAtomic: parseUsdc(data.overageAllowance, true),
      singleTransactionLimitAtomic:
        data.singleTransactionLimit === null ? null : parseUsdc(data.singleTransactionLimit, true),
      dailyLimitAtomic: data.dailyLimit === null ? null : parseUsdc(data.dailyLimit, true),
    },
  });
  await tx.policyCategory.createMany({
    data: data.allowedCategoryIds.map((categoryId) => ({
      companyId,
      policyId: policy.id,
      categoryId,
    })),
  });
  return policy;
}
export function policyService(prisma: PrismaClient, clock: Clock = systemClock) {
  const find = async (scope: CompanyScope, id: string) => {
    requireAdmin(scope);
    const row = await prisma.spendingPolicy.findFirst({
      where: { companyId: scope.companyId, id },
      include: { policyCategory_policy_rows: { select: { categoryId: true } } },
    });
    if (!row) throw new ApiError(404, "NOT_FOUND", "Policy not found");
    return row;
  };
  return {
    async create(scope: CompanyScope, data: PolicyCreate) {
      requireAdmin(scope);
      return financialTransaction(
        prisma,
        { companyId: scope.companyId, treasuryIds: [] },
        async (tx) => {
          await lockMembership(tx, scope, true);
          const policy = await createPolicy(tx, scope.companyId, data);
          const dto = policyDto(policy, data.allowedCategoryIds);
          await tx.auditEvent.create({
            data: {
              companyId: scope.companyId,
              actorUserId: scope.actorUserId,
              action: "POLICY_CREATED",
              entityType: "SpendingPolicy",
              entityId: policy.id,
              after: jsonObject(dto),
            },
          });
          return dto;
        },
      );
    },
    async get(scope: CompanyScope, id: string) {
      const row = await find(scope, id);
      return policyDto(
        row,
        row.policyCategory_policy_rows.map((category) => category.categoryId),
      );
    },
    async list(scope: CompanyScope, query: PolicyList) {
      requireAdmin(scope);
      const cursor = query.cursor ? (await find(scope, query.cursor)).id : null;
      const status = query.status ?? null;
      return prisma.$transaction(
        async (tx) => {
          const ids = await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM trevio.spending_policies WHERE company_id=${scope.companyId}::uuid AND (${status}::text IS NULL OR status::text=${status}) AND (${cursor}::uuid IS NULL OR (created_at,id) > (SELECT created_at,id FROM trevio.spending_policies WHERE company_id=${scope.companyId}::uuid AND id=${cursor}::uuid)) ORDER BY created_at,id LIMIT ${query.limit + 1}`;
          const rows = await tx.spendingPolicy.findMany({
            where: { companyId: scope.companyId, id: { in: ids.map((row) => row.id) } },
            include: { policyCategory_policy_rows: { select: { categoryId: true } } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
          return {
            items: rows.slice(0, query.limit).map((row) =>
              policyDto(
                row,
                row.policyCategory_policy_rows.map((category) => category.categoryId),
              ),
            ),
            nextCursor: rows.length > query.limit ? rows[query.limit - 1].id : null,
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
    async patch(scope: CompanyScope, id: string, data: PolicyPatch) {
      await find(scope, id);
      const employees = await prisma.employee.findMany({
        where: { companyId: scope.companyId, activePolicyId: id },
      });
      const employeeIds = employees.map((employee) => employee.id).sort();
      const accounts = await prisma.spendingAccount.findMany({
        where: { companyId: scope.companyId, employeeId: { in: employeeIds } },
        select: { treasuryId: true },
      });
      const pending = await prisma.expenseReservation.findMany({
        where: { companyId: scope.companyId, employeeId: { in: employeeIds }, status: "ACTIVE" },
        select: { treasuryId: true, categoryBudgetId: true },
      });
      const treasuryIds = [
        ...new Set([...accounts, ...pending].map((row) => row.treasuryId)),
      ].sort();
      return financialTransaction(
        prisma,
        {
          companyId: scope.companyId,
          treasuryIds,
          employeeIds,
          budgetIds: pending.map((row) => row.categoryBudgetId),
        },
        async (tx) => {
          await lockMembership(tx, scope, true);
          await tx.$queryRaw`SELECT id FROM trevio.spending_policies WHERE company_id=${scope.companyId}::uuid AND id=${id}::uuid FOR UPDATE`;
          const current = await tx.spendingPolicy.findFirstOrThrow({
            where: { companyId: scope.companyId, id },
            include: { policyCategory_policy_rows: { select: { categoryId: true } } },
          });
          const affected = await tx.employee.findMany({
            where: { companyId: scope.companyId, activePolicyId: id },
            orderBy: { id: "asc" },
          });
          const currentAccounts = await tx.spendingAccount.findMany({
            where: { companyId: scope.companyId, employeeId: { in: employeeIds } },
            select: { treasuryId: true },
          });
          const currentPending = await tx.expenseReservation.findMany({
            where: {
              companyId: scope.companyId,
              employeeId: { in: employeeIds },
              status: "ACTIVE",
            },
            select: { treasuryId: true },
          });
          if (
            affected.map((employee) => employee.id).join() !== employeeIds.join() ||
            [...currentAccounts, ...currentPending].some(
              (row) => !treasuryIds.includes(row.treasuryId),
            )
          )
            throw new ApiError(
              409,
              "POLICY_ASSIGNMENTS_CHANGED",
              "Policy assignments changed; retry with current resources",
            );
          const nextType = data.periodType ?? current.periodType;
          if (nextType !== current.periodType && !data.periodTransition?.preserveConsumption)
            throw new ApiError(
              409,
              "PERIOD_TRANSITION_REQUIRED",
              "Confirm a period transition preserving historical consumption",
            );
          const periodLimitAtomic =
            data.periodLimit === undefined
              ? current.periodLimitAtomic
              : parseUsdc(data.periodLimit, true);
          const overageAllowanceAtomic =
            data.overageAllowance === undefined
              ? current.overageAllowanceAtomic
              : parseUsdc(data.overageAllowance, true);
          if (periodLimitAtomic + overageAllowanceAtomic > MAX_ATOMIC)
            throw new ApiError(
              400,
              "POLICY_CEILING_TOO_LARGE",
              "Combined policy ceiling exceeds supported range",
            );
          if (current.version >= 2147483647)
            throw new ApiError(
              409,
              "POLICY_VERSION_EXHAUSTED",
              "Policy version cannot be incremented",
            );
          const now = clock();
          const company = await tx.company.findUniqueOrThrow({ where: { id: scope.companyId } });
          for (const employee of affected)
            await recordPeriodTransition(
              tx,
              employee,
              current.periodType,
              nextType,
              company.timezone,
              now,
              data.periodTransition,
            );
          if (data.allowedCategoryIds) {
            await validatePolicyCategories(tx, scope.companyId, data.allowedCategoryIds);
            await tx.policyCategory.deleteMany({
              where: { companyId: scope.companyId, policyId: id },
            });
            await tx.policyCategory.createMany({
              data: data.allowedCategoryIds.map((categoryId) => ({
                companyId: scope.companyId,
                policyId: id,
                categoryId,
              })),
            });
          }
          const changed = await tx.spendingPolicy.update({
            where: { companyId_id: { companyId: scope.companyId, id } },
            data: {
              ...(data.name ? { name: data.name } : {}),
              ...(data.status ? { status: data.status } : {}),
              periodType: nextType,
              periodLimitAtomic,
              overageAllowanceAtomic,
              ...(data.singleTransactionLimit !== undefined
                ? {
                    singleTransactionLimitAtomic:
                      data.singleTransactionLimit === null
                        ? null
                        : parseUsdc(data.singleTransactionLimit, true),
                  }
                : {}),
              ...(data.dailyLimit !== undefined
                ? {
                    dailyLimitAtomic:
                      data.dailyLimit === null ? null : parseUsdc(data.dailyLimit, true),
                  }
                : {}),
              version: { increment: 1 },
            },
          });
          if (employeeIds.length)
            await tx.employee.updateMany({
              where: { companyId: scope.companyId, id: { in: employeeIds } },
              data: { authorizationEpoch: { increment: 1 } },
            });
          const dto = policyDto(
            changed,
            data.allowedCategoryIds ??
              current.policyCategory_policy_rows.map((category) => category.categoryId),
          );
          await tx.auditEvent.create({
            data: {
              companyId: scope.companyId,
              actorUserId: scope.actorUserId,
              action: "POLICY_UPDATED",
              entityType: "SpendingPolicy",
              entityId: id,
              before: jsonObject(
                policyDto(
                  current,
                  current.policyCategory_policy_rows.map((category) => category.categoryId),
                ),
              ),
              after: jsonObject(dto),
            },
          });
          return dto;
        },
      );
    },
  };
}
