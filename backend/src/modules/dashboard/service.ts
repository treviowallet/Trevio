import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { lockMembership, type CompanyScope } from "../../plugins/auth.js";
import type { Transaction } from "../../plugins/database.js";
import { employeeConsumption } from "../policies/consumption.js";
import { treasuryAllocation } from "../category-budgets/accounting.js";
import { latestObservation, balanceObservationDto } from "../treasuries/observations.js";
import { formatUsdcTotal } from "../../utils/money.js";
import { policyPeriod, systemClock, type Clock } from "../../utils/periods.js";
import { ApiError } from "../../plugins/errors.js";

export type TreasuryMetrics = {
  id: string;
  name: string;
  status: string;
  walletAddress: string;
  totalBalance: string | null;
  pendingPayments: string;
  availableToSpend: string | null;
  availableToAllocate: string | null;
  allocatedRemaining: string | null;
  fundingRequired: string | null;
  observation: {
    slot: string | null;
    observedAt: string | null;
    status: string;
    stale: boolean;
    usable: boolean;
  };
};
async function employeeMetrics(
  tx: Transaction,
  scope: CompanyScope,
  timezone: string,
  now: Date,
  treasuryId?: string,
) {
  const month = policyPeriod("MONTHLY", timezone, () => now);
  const employees = await tx.employee.findMany({
    where: {
      companyId: scope.companyId,
      ...(scope.role === "EMPLOYEE" ? { authUserId: scope.actorUserId } : {}),
    },
    orderBy: { id: "asc" },
  });
  if (scope.role === "EMPLOYEE" && employees.length !== 1)
    throw new ApiError(403, "EMPLOYEE_REQUIRED", "Employee account is required");
  return Promise.all(
    employees.map(async (employee) => {
      const policy = employee.activePolicyId
        ? await tx.spendingPolicy.findFirst({
            where: { companyId: scope.companyId, id: employee.activePolicyId },
          })
        : null;
      const consumption = policy
        ? await employeeConsumption(tx, employee, policy, timezone, now)
        : null;
      const reservations = await tx.expenseReservation.findMany({
        where: {
          companyId: scope.companyId,
          employeeId: employee.id,
          status: { in: ["ACTIVE", "CONSUMED"] },
        },
      });
      const committed =
        consumption?.committed ??
        reservations.reduce(
          (sum, row) =>
            sum +
            (row.status === "ACTIVE" ||
            (row.policyPeriodStart <= now && (!row.policyPeriodEnd || row.policyPeriodEnd > now))
              ? row.amountAtomic
              : 0n),
          0n,
        );
      const spent = await tx.expense.aggregate({
        where: {
          companyId: scope.companyId,
          employeeId: employee.id,
          status: "CONFIRMED",
          settledAt: { gte: month.start, lt: month.end! },
          ...(treasuryId ? { treasuryId } : {}),
        },
        _sum: { amountAtomic: true },
      });
      const pending = reservations
        .filter((row) => row.status === "ACTIVE" && (!treasuryId || row.treasuryId === treasuryId))
        .reduce((sum, row) => sum + row.amountAtomic, 0n);
      const allPending = reservations
        .filter((row) => row.status === "ACTIVE")
        .reduce((sum, row) => sum + row.amountAtomic, 0n);
      const remaining = policy
        ? policy.periodLimitAtomic + policy.overageAllowanceAtomic - committed
        : null;
      return {
        employeeId: employee.id,
        name: employee.name,
        policyStatus: policy?.status ?? null,
        periodType: policy?.periodType ?? null,
        employeeSpendingLimit: policy ? formatUsdcTotal(policy.periodLimitAtomic) : null,
        overageAllowance: policy ? formatUsdcTotal(policy.overageAllowanceAtomic) : null,
        committedSpend: formatUsdcTotal(committed),
        spentThisPeriod: formatUsdcTotal(committed - allPending),
        remaining: remaining === null ? null : formatUsdcTotal(remaining < 0n ? 0n : remaining),
        pendingPayments: formatUsdcTotal(pending),
        spentThisMonth: formatUsdcTotal(spent._sum.amountAtomic ?? 0n),
        periodStart: consumption?.period.start.toISOString() ?? null,
        periodEnd: consumption?.period.end?.toISOString() ?? null,
      };
    }),
  );
}

export function dashboardService(
  prisma: PrismaClient,
  env: Environment,
  clock: Clock = systemClock,
) {
  return {
    async get(scope: CompanyScope, treasuryId?: string) {
      return prisma.$transaction(
        async (tx) => {
          await lockMembership(tx, scope, scope.role === "ADMIN");
          const now = clock(),
            company = await tx.company.findUniqueOrThrow({ where: { id: scope.companyId } });
          const month = policyPeriod("MONTHLY", company.timezone, () => now);
          if (scope.role === "EMPLOYEE") {
            if (treasuryId) {
              const employee = await tx.employee.findFirst({
                where: { companyId: scope.companyId, authUserId: scope.actorUserId },
              });
              const own =
                employee &&
                ((await tx.spendingAccount.count({
                  where: { companyId: scope.companyId, employeeId: employee.id, treasuryId },
                })) ||
                  (await tx.expense.count({
                    where: { companyId: scope.companyId, employeeId: employee.id, treasuryId },
                  })));
              if (!own) throw new ApiError(404, "NOT_FOUND", "Treasury not found");
            }
            const [metrics] = await employeeMetrics(tx, scope, company.timezone, now, treasuryId);
            return {
              role: "EMPLOYEE" as const,
              timezone: company.timezone,
              asOf: now.toISOString(),
              ...metrics,
            };
          }
          const rows = await tx.treasury.findMany({
            where: { companyId: scope.companyId, ...(treasuryId ? { id: treasuryId } : {}) },
            orderBy: { id: "asc" },
          });
          if (treasuryId && !rows.length)
            throw new ApiError(404, "NOT_FOUND", "Treasury not found");
          let balance = 0n,
            pending = 0n,
            spend = 0n,
            allocate = 0n,
            allocated = 0n,
            deficit = 0n,
            complete = true;
          const treasuries: TreasuryMetrics[] = [];
          for (const treasury of rows) {
            const treasuryScope = { companyId: scope.companyId, treasuryId: treasury.id };
            const observation = await latestObservation(tx, treasuryScope);
            const provenance = balanceObservationDto(observation, now, env.BALANCE_MAX_AGE_MS);
            const usable = Boolean(
              observation &&
              !provenance.stale &&
              observation.status === "RECONCILED" &&
              observation.attemptVersion === treasury.attemptVersion &&
              treasury.status === "ACTIVE",
            );
            const accounting = observation
              ? await treasuryAllocation(tx, treasuryScope, month, observation)
              : null;
            const reserves = await tx.expenseReservation.aggregate({
              where: { ...treasuryScope, status: "ACTIVE" },
              _sum: { amountAtomic: true },
            });
            const reserved = reserves._sum.amountAtomic ?? 0n;
            pending += reserved;
            if (observation) balance += observation.amountAtomic;
            else complete = false;
            if (accounting && usable) {
              spend += accounting.availableToSpend;
              allocate += accounting.availableToAllocate;
              allocated += accounting.allocatedRemaining;
              deficit += accounting.fundingRequired;
            } else complete = false;
            treasuries.push({
              id: treasury.id,
              name: treasury.name,
              status: treasury.status,
              walletAddress: treasury.walletAddress,
              totalBalance: observation ? formatUsdcTotal(observation.amountAtomic) : null,
              pendingPayments: formatUsdcTotal(reserved),
              availableToSpend:
                accounting && usable ? formatUsdcTotal(accounting.availableToSpend) : null,
              availableToAllocate:
                accounting && usable ? formatUsdcTotal(accounting.availableToAllocate) : null,
              allocatedRemaining: accounting
                ? formatUsdcTotal(accounting.allocatedRemaining)
                : null,
              fundingRequired:
                accounting && usable ? formatUsdcTotal(accounting.fundingRequired) : null,
              observation: {
                slot: provenance.slot,
                observedAt: provenance.observedAt,
                status: provenance.status,
                stale: provenance.stale,
                usable,
              },
            });
          }
          const employees = await employeeMetrics(tx, scope, company.timezone, now, treasuryId);
          const spent = await tx.expense.aggregate({
            where: {
              companyId: scope.companyId,
              status: "CONFIRMED",
              settledAt: { gte: month.start, lt: month.end! },
              ...(treasuryId ? { treasuryId } : {}),
            },
            _sum: { amountAtomic: true },
          });
          return {
            role: "ADMIN" as const,
            timezone: company.timezone,
            asOf: now.toISOString(),
            totalBalance: rows.every(
              (row) => treasuries.find((t) => t.id === row.id)?.totalBalance !== null,
            )
              ? formatUsdcTotal(balance)
              : null,
            pendingPayments: formatUsdcTotal(pending),
            spentThisMonth: formatUsdcTotal(spent._sum.amountAtomic ?? 0n),
            committedSpend: formatUsdcTotal(
              employees.reduce((sum, row) => sum + BigInt(row.committedSpend.replace(".", "")), 0n),
            ),
            employeeSpendingLimit: null,
            employees,
            availableToSpend: complete ? formatUsdcTotal(spend) : null,
            availableToAllocate: complete ? formatUsdcTotal(allocate) : null,
            allocatedRemaining: complete ? formatUsdcTotal(allocated) : null,
            fundingRequired: complete ? formatUsdcTotal(deficit) : null,
            treasuries,
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
  };
}
