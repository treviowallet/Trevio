import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { lockMembership, requireAdmin, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { jsonObject } from "../../utils/json.js";
import { parseUsdc } from "../../utils/money.js";
import { policyPeriod, systemClock, type Clock } from "../../utils/periods.js";
import { requireUsableBalance } from "../treasuries/observations.js";
import { budgetAccounting, budgetDto, finiteCommitment, treasuryAllocation } from "./accounting.js";
import type { BudgetCreate, BudgetList, BudgetPatch } from "./schemas.js";

function conflict(error: unknown): never {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")
    throw new ApiError(
      409,
      "CATEGORY_BUDGET_CONFLICT",
      "Category already has a budget in this Treasury",
    );
  throw error;
}
export function budgetService(prisma: PrismaClient, env: Environment, clock: Clock = systemClock) {
  const find = async (scope: CompanyScope, id: string) => {
    requireAdmin(scope);
    const row = await prisma.categoryBudget.findFirst({
      where: { companyId: scope.companyId, id },
    });
    if (!row) throw new ApiError(404, "NOT_FOUND", "Category budget not found");
    return row;
  };
  const month = async (tx: Transaction, scope: CompanyScope, now: Date) => {
    const company = await tx.company.findUniqueOrThrow({ where: { id: scope.companyId } });
    return policyPeriod("MONTHLY", company.timezone, () => now);
  };
  return {
    async create(scope: CompanyScope, data: BudgetCreate) {
      requireAdmin(scope);
      return financialTransaction(
        prisma,
        { companyId: scope.companyId, treasuryIds: [data.treasuryId] },
        async (tx) => {
          await lockMembership(tx, scope, true);
          const category = await tx.$queryRaw<
            { id: string; status: string }[]
          >`SELECT id,status FROM trevio.categories WHERE company_id=${scope.companyId}::uuid AND id=${data.categoryId}::uuid FOR SHARE`;
          if (!category.length) throw new ApiError(404, "NOT_FOUND", "Category not found");
          if (category[0].status !== "ACTIVE")
            throw new ApiError(409, "CATEGORY_INACTIVE", "Category is inactive");
          const limit = data.monthlyLimit === null ? null : parseUsdc(data.monthlyLimit, true);
          const now = clock();
          const period = await month(tx, scope, now);
          if (limit !== null && limit > 0n) {
            const treasury = await tx.treasury.findUniqueOrThrow({
              where: { id: data.treasuryId },
            });
            const observation = await requireUsableBalance(
              tx,
              treasury,
              now,
              env.BALANCE_MAX_AGE_MS,
            );
            const allocation = await treasuryAllocation(
              tx,
              { companyId: scope.companyId, treasuryId: data.treasuryId },
              period,
              observation,
            );
            if (allocation.rawAvailableToAllocate < limit)
              throw new ApiError(
                409,
                "TREASURY_ALLOCATION_INSUFFICIENT",
                "Treasury has insufficient unallocated credit",
              );
          }
          const budget = await tx.categoryBudget.create({
            data: {
              companyId: scope.companyId,
              categoryId: data.categoryId,
              treasuryId: data.treasuryId,
              monthlyLimitAtomic: limit,
            },
          });
          const dto = budgetDto(budget, { spent: 0n, reserved: 0n, oldPending: 0n });
          await tx.auditEvent.create({
            data: {
              companyId: scope.companyId,
              actorUserId: scope.actorUserId,
              action: "CATEGORY_BUDGET_CREATED",
              entityType: "CategoryBudget",
              entityId: budget.id,
              after: jsonObject(dto),
            },
          });
          return dto;
        },
      ).catch(conflict);
    },
    async get(scope: CompanyScope, id: string) {
      const before = await find(scope, id);
      return financialTransaction(
        prisma,
        { companyId: scope.companyId, treasuryIds: [before.treasuryId], budgetIds: [id] },
        async (tx) => {
          await lockMembership(tx, scope, true);
          const accounting = await budgetAccounting(
            tx,
            { companyId: scope.companyId, treasuryId: before.treasuryId },
            await month(tx, scope, clock()),
          );
          return budgetDto(
            accounting.budgets.find((row) => row.id === id)!,
            accounting.totals.get(id)!,
          );
        },
      );
    },
    async patch(scope: CompanyScope, id: string, data: BudgetPatch) {
      const before = await find(scope, id);
      return financialTransaction(
        prisma,
        { companyId: scope.companyId, treasuryIds: [before.treasuryId], budgetIds: [id] },
        async (tx) => {
          await lockMembership(tx, scope, true);
          const now = clock();
          const period = await month(tx, scope, now);
          const treasuryScope = { companyId: scope.companyId, treasuryId: before.treasuryId };
          const accounting = await budgetAccounting(tx, treasuryScope, period);
          const current = accounting.budgets.find((row) => row.id === id)!;
          const totals = accounting.totals.get(id)!;
          const nextLimit =
            data.monthlyLimit === undefined
              ? current.monthlyLimitAtomic
              : data.monthlyLimit === null
                ? null
                : parseUsdc(data.monthlyLimit, true);
          if (
            data.monthlyLimit !== undefined &&
            nextLimit !== null &&
            nextLimit < totals.spent + totals.reserved
          )
            throw new ApiError(
              409,
              "BUDGET_BELOW_COMMITTED",
              "Budget cannot be below confirmed spending plus active reservations",
            );
          const delta =
            finiteCommitment(nextLimit, totals) -
            finiteCommitment(current.monthlyLimitAtomic, totals);
          if (delta > 0n) {
            const category = await tx.$queryRaw<
              { status: string }[]
            >`SELECT status FROM trevio.categories WHERE company_id=${scope.companyId}::uuid AND id=${current.categoryId}::uuid FOR SHARE`;
            if (category[0]?.status !== "ACTIVE")
              throw new ApiError(409, "CATEGORY_INACTIVE", "Category is inactive");
            const treasury = await tx.treasury.findUniqueOrThrow({
              where: { id: before.treasuryId },
            });
            const observation = await requireUsableBalance(
              tx,
              treasury,
              now,
              env.BALANCE_MAX_AGE_MS,
            );
            const allocation = await treasuryAllocation(tx, treasuryScope, period, observation);
            if (allocation.rawAvailableToAllocate < delta)
              throw new ApiError(
                409,
                "TREASURY_ALLOCATION_INSUFFICIENT",
                "Treasury has insufficient unallocated credit",
              );
          }
          const changed = await tx.categoryBudget.update({
            where: { companyId_id: { companyId: scope.companyId, id } },
            data: {
              monthlyLimitAtomic: nextLimit,
              ...(data.status ? { status: data.status } : {}),
            },
          });
          const dto = budgetDto(changed, totals);
          await tx.auditEvent.create({
            data: {
              companyId: scope.companyId,
              actorUserId: scope.actorUserId,
              action: "CATEGORY_BUDGET_UPDATED",
              entityType: "CategoryBudget",
              entityId: id,
              before: jsonObject(budgetDto(current, totals)),
              after: jsonObject(dto),
            },
          });
          return dto;
        },
      );
    },
    async list(scope: CompanyScope, query: BudgetList) {
      requireAdmin(scope);
      const cursor = query.cursor ? (await find(scope, query.cursor)).id : null;
      const treasuryId = query.treasuryId ?? null;
      const categoryId = query.categoryId ?? null;
      const status = query.status ?? null;
      const ids = await prisma.$queryRaw<
        { id: string; treasury_id: string }[]
      >`SELECT id, treasury_id FROM trevio.category_budgets WHERE company_id=${scope.companyId}::uuid AND (${treasuryId}::uuid IS NULL OR treasury_id=${treasuryId}::uuid) AND (${categoryId}::uuid IS NULL OR category_id=${categoryId}::uuid) AND (${status}::text IS NULL OR status::text=${status}) AND (${cursor}::uuid IS NULL OR (created_at,id) > (SELECT created_at,id FROM trevio.category_budgets WHERE company_id=${scope.companyId}::uuid AND id=${cursor}::uuid)) ORDER BY created_at,id LIMIT ${query.limit + 1}`;
      return financialTransaction(
        prisma,
        {
          companyId: scope.companyId,
          treasuryIds: ids.map((row) => row.treasury_id),
          budgetIds: ids.map((row) => row.id),
        },
        async (tx) => {
          await lockMembership(tx, scope, true);
          const period = await month(tx, scope, clock());
          const dtos = new Map<string, ReturnType<typeof budgetDto>>();
          for (const id of [...new Set(ids.map((row) => row.treasury_id))]) {
            const accounting = await budgetAccounting(
              tx,
              { companyId: scope.companyId, treasuryId: id },
              period,
            );
            for (const budget of accounting.budgets)
              dtos.set(budget.id, budgetDto(budget, accounting.totals.get(budget.id)!));
          }
          return {
            items: ids.slice(0, query.limit).map((row) => dtos.get(row.id)!),
            nextCursor: ids.length > query.limit ? ids[query.limit - 1].id : null,
          };
        },
      );
    },
  };
}
