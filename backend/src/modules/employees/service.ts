import type { Environment } from "../../config/env.js";
import type { Employee, PrismaClient, SpendingAccount } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { lockMembership, requireAdmin, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { jsonObject } from "../../utils/json.js";
import { systemClock, type Clock } from "../../utils/periods.js";
import { createPolicy, policyDto } from "../policies/service.js";
import { assignEmployeePolicy } from "../policies/consumption.js";
import { enqueueInvitation, revokePendingInvitations } from "../invitations/service.js";
import type {
  AccountList,
  AccountPatch,
  EmployeeCreate,
  EmployeeList,
  EmployeePatch,
} from "./schemas.js";

export function accountDto(account: SpendingAccount) {
  return {
    id: account.id,
    employeeId: account.employeeId,
    treasuryId: account.treasuryId,
    activeAssignmentId: account.activeAssignmentId,
    name: account.name,
    status: account.status,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}
export function employeeDto(employee: Employee, account: SpendingAccount | null) {
  return {
    id: employee.id,
    name: employee.name,
    email: employee.email,
    department: employee.department,
    jobTitle: employee.jobTitle,
    status: employee.status,
    policyId: employee.activePolicyId,
    spendingAccount: account ? accountDto(account) : null,
    createdAt: employee.createdAt.toISOString(),
    updatedAt: employee.updatedAt.toISOString(),
  };
}
const emailConflict = (error: unknown): never => {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")
    throw new ApiError(
      409,
      "EMPLOYEE_EMAIL_CONFLICT",
      "Employee email already exists in this company",
    );
  throw error;
};
async function employeeFinancialResources(
  prisma: PrismaClient,
  companyId: string,
  employeeId: string,
  extraTreasuryId?: string,
) {
  const accounts = await prisma.spendingAccount.findMany({
    where: { companyId, employeeId },
    select: { treasuryId: true },
  });
  const pending = await prisma.expenseReservation.findMany({
    where: { companyId, employeeId, status: "ACTIVE" },
    select: { treasuryId: true, categoryBudgetId: true },
  });
  const treasuryIds = [
    ...new Set(
      [...accounts, ...pending]
        .map((row) => row.treasuryId)
        .concat(extraTreasuryId ? [extraTreasuryId] : []),
    ),
  ];
  return {
    companyId,
    treasuryIds,
    employeeIds: [employeeId],
    budgetIds: pending.map((row) => row.categoryBudgetId),
  };
}
async function checkDiscoveredResources(
  tx: Transaction,
  companyId: string,
  employeeId: string,
  treasuryIds: string[],
) {
  const account = await tx.spendingAccount.findFirst({ where: { companyId, employeeId } });
  const pending = await tx.expenseReservation.findMany({
    where: { companyId, employeeId, status: "ACTIVE" },
    select: { treasuryId: true },
  });
  if (
    (account && !treasuryIds.includes(account.treasuryId)) ||
    pending.some((row) => !treasuryIds.includes(row.treasuryId))
  )
    throw new ApiError(
      409,
      "EMPLOYEE_ASSIGNMENTS_CHANGED",
      "Employee assignments changed; retry with current resources",
    );
  return account;
}
export function employeeService(
  prisma: PrismaClient,
  env: Environment,
  clock: Clock = systemClock,
) {
  const find = async (scope: CompanyScope, id: string) => {
    requireAdmin(scope);
    const row = await prisma.employee.findFirst({ where: { companyId: scope.companyId, id } });
    if (!row) throw new ApiError(404, "NOT_FOUND", "Employee not found");
    return row;
  };
  return {
    async create(scope: CompanyScope, data: EmployeeCreate) {
      requireAdmin(scope);
      return financialTransaction(
        prisma,
        { companyId: scope.companyId, treasuryIds: [data.treasuryId] },
        async (tx) => {
          await lockMembership(tx, scope, true);
          let policyId: string;
          if (data.policy) {
            const policy = await createPolicy(tx, scope.companyId, data.policy);
            policyId = policy.id;
            await tx.auditEvent.create({
              data: {
                companyId: scope.companyId,
                actorUserId: scope.actorUserId,
                action: "POLICY_CREATED",
                entityType: "SpendingPolicy",
                entityId: policyId,
                after: jsonObject(policyDto(policy, data.policy.allowedCategoryIds)),
              },
            });
          } else {
            if (!data.policyId) throw new ApiError(400, "POLICY_REQUIRED", "Provide a policy");
            await tx.$queryRaw`SELECT id FROM trevio.spending_policies WHERE company_id=${scope.companyId}::uuid AND id=${data.policyId}::uuid FOR SHARE`;
            const policy = await tx.spendingPolicy.findFirst({
              where: { companyId: scope.companyId, id: data.policyId },
            });
            if (!policy) throw new ApiError(404, "NOT_FOUND", "Policy not found");
            if (policy.status !== "ACTIVE")
              throw new ApiError(409, "POLICY_INACTIVE", "Policy is inactive");
            policyId = policy.id;
          }
          const employee = await tx.employee.create({
            data: {
              companyId: scope.companyId,
              name: data.name,
              email: data.email,
              department: data.department,
              jobTitle: data.jobTitle,
              activePolicyId: policyId,
            },
          });
          const account = await tx.spendingAccount.create({
            data: {
              companyId: scope.companyId,
              employeeId: employee.id,
              treasuryId: data.treasuryId,
              name: data.spendingAccountName ?? `${employee.name} spending account`,
            },
          });
          const assignment = await tx.spendingAccountAssignment.create({
            data: {
              companyId: scope.companyId,
              employeeId: employee.id,
              treasuryId: data.treasuryId,
              spendingAccountId: account.id,
              revision: 1,
            },
          });
          const currentAccount = await tx.spendingAccount.update({
            where: { id: account.id },
            data: { activeAssignmentId: assignment.id },
          });
          await enqueueInvitation(tx, env, employee, clock(), scope.actorUserId);
          const dto = employeeDto(employee, currentAccount);
          await tx.auditEvent.create({
            data: {
              companyId: scope.companyId,
              actorUserId: scope.actorUserId,
              action: "EMPLOYEE_CREATED",
              entityType: "Employee",
              entityId: employee.id,
              after: jsonObject(dto),
            },
          });
          return dto;
        },
      ).catch(emailConflict);
    },
    async get(scope: CompanyScope, id: string) {
      const employee = await find(scope, id);
      return employeeDto(
        employee,
        await prisma.spendingAccount.findFirst({
          where: { companyId: scope.companyId, employeeId: employee.id },
        }),
      );
    },
    async list(scope: CompanyScope, query: EmployeeList) {
      requireAdmin(scope);
      const cursor = query.cursor ? (await find(scope, query.cursor)).id : null;
      const status = query.status ?? null;
      return prisma.$transaction(
        async (tx) => {
          const ids = await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM trevio.employees WHERE company_id=${scope.companyId}::uuid AND (${status}::text IS NULL OR status::text=${status}) AND (${cursor}::uuid IS NULL OR (created_at,id) > (SELECT created_at,id FROM trevio.employees WHERE company_id=${scope.companyId}::uuid AND id=${cursor}::uuid)) ORDER BY created_at,id LIMIT ${query.limit + 1}`;
          const employees = await tx.employee.findMany({
            where: { companyId: scope.companyId, id: { in: ids.map((row) => row.id) } },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
          const accounts = await tx.spendingAccount.findMany({
            where: { companyId: scope.companyId, employeeId: { in: ids.map((row) => row.id) } },
          });
          return {
            items: employees
              .slice(0, query.limit)
              .map((employee) =>
                employeeDto(
                  employee,
                  accounts.find((account) => account.employeeId === employee.id) ?? null,
                ),
              ),
            nextCursor: employees.length > query.limit ? employees[query.limit - 1].id : null,
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
    async patch(scope: CompanyScope, id: string, data: EmployeePatch) {
      const before = await find(scope, id);
      const locks = await employeeFinancialResources(prisma, scope.companyId, before.id);
      return financialTransaction(prisma, locks, async (tx) => {
        await lockMembership(tx, scope, true);
        const account = await checkDiscoveredResources(
          tx,
          scope.companyId,
          before.id,
          locks.treasuryIds,
        );
        let current = await tx.employee.findUniqueOrThrow({ where: { id: before.id } });
        const original = employeeDto(current, account);
        if (data.email && data.email !== current.email && current.authUserId)
          throw new ApiError(
            409,
            "EMPLOYEE_EMAIL_REBIND_REQUIRED",
            "Accepted employee email requires explicit identity migration",
          );
        if (data.status === "ACTIVE" && !current.authUserId)
          throw new ApiError(
            409,
            "INVITATION_ACCEPTANCE_REQUIRED",
            "Employee must accept an invitation before activation",
          );
        if (data.policyId && data.policyId !== current.activePolicyId) {
          const company = await tx.company.findUniqueOrThrow({ where: { id: scope.companyId } });
          current = await assignEmployeePolicy(
            tx,
            current,
            data.policyId,
            company.timezone,
            clock(),
            data.periodTransition,
          );
        }
        const emailChanged = data.email !== undefined && data.email !== current.email;
        current = await tx.employee.update({
          where: { id: current.id },
          data: {
            ...(data.name ? { name: data.name } : {}),
            ...(data.email ? { email: data.email } : {}),
            ...(data.department !== undefined ? { department: data.department } : {}),
            ...(data.jobTitle !== undefined ? { jobTitle: data.jobTitle } : {}),
            ...(data.status ? { status: data.status } : {}),
            authorizationEpoch: { increment: 1 },
          },
        });
        if (data.status === "INACTIVE")
          await revokePendingInvitations(tx, scope.companyId, current.id, scope.actorUserId);
        else if (emailChanged) {
          current = await tx.employee.update({
            where: { id: current.id },
            data: { status: "INVITED" },
          });
          await enqueueInvitation(tx, env, current, clock(), scope.actorUserId);
        }
        const dto = employeeDto(current, account);
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action: "EMPLOYEE_UPDATED",
            entityType: "Employee",
            entityId: current.id,
            before: jsonObject(original),
            after: jsonObject(dto),
          },
        });
        return dto;
      }).catch(emailConflict);
    },
    async listAccounts(scope: CompanyScope, query: AccountList) {
      const own =
        scope.role === "EMPLOYEE"
          ? await prisma.employee.findFirst({
              where: { companyId: scope.companyId, authUserId: scope.actorUserId },
            })
          : null;
      if (scope.role === "EMPLOYEE" && !own)
        throw new ApiError(403, "EMPLOYEE_IDENTITY_REQUIRED", "Employee identity is required");
      if (own && query.employeeId && query.employeeId !== own.id)
        throw new ApiError(404, "NOT_FOUND", "Spending account not found");
      const employeeId = own?.id ?? query.employeeId ?? null;
      const cursor = query.cursor ?? null;
      if (cursor) {
        const row = await prisma.spendingAccount.findFirst({
          where: { companyId: scope.companyId, id: cursor, ...(employeeId ? { employeeId } : {}) },
        });
        if (!row) throw new ApiError(404, "NOT_FOUND", "Spending account not found");
      }
      const ids = await prisma.$queryRaw<
        { id: string }[]
      >`SELECT id FROM trevio.spending_accounts WHERE company_id=${scope.companyId}::uuid AND (${employeeId}::uuid IS NULL OR employee_id=${employeeId}::uuid) AND (${cursor}::uuid IS NULL OR (created_at,id) > (SELECT created_at,id FROM trevio.spending_accounts WHERE company_id=${scope.companyId}::uuid AND id=${cursor}::uuid)) ORDER BY created_at,id LIMIT ${query.limit + 1}`;
      const rows = await prisma.spendingAccount.findMany({
        where: { companyId: scope.companyId, id: { in: ids.map((row) => row.id) } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return {
        items: rows.slice(0, query.limit).map(accountDto),
        nextCursor: rows.length > query.limit ? rows[query.limit - 1].id : null,
      };
    },
    async patchAccount(scope: CompanyScope, id: string, data: AccountPatch) {
      requireAdmin(scope);
      const account = await prisma.spendingAccount.findFirst({
        where: { companyId: scope.companyId, id },
      });
      if (!account) throw new ApiError(404, "NOT_FOUND", "Spending account not found");
      const locks = await employeeFinancialResources(
        prisma,
        scope.companyId,
        account.employeeId,
        data.treasuryId,
      );
      return financialTransaction(prisma, locks, async (tx) => {
        await lockMembership(tx, scope, true);
        const current = await checkDiscoveredResources(
          tx,
          scope.companyId,
          account.employeeId,
          locks.treasuryIds,
        );
        if (!current || current.id !== account.id)
          throw new ApiError(404, "NOT_FOUND", "Spending account not found");
        let activeAssignmentId = current.activeAssignmentId;
        if (data.treasuryId && data.treasuryId !== current.treasuryId) {
          const latest = await tx.spendingAccountAssignment.findFirst({
            where: { companyId: scope.companyId, spendingAccountId: current.id },
            orderBy: { revision: "desc" },
          });
          const assignment = await tx.spendingAccountAssignment.create({
            data: {
              companyId: scope.companyId,
              employeeId: account.employeeId,
              spendingAccountId: current.id,
              treasuryId: data.treasuryId,
              revision: (latest?.revision ?? 0) + 1,
            },
          });
          activeAssignmentId = assignment.id;
        }
        const changed = await tx.spendingAccount.update({
          where: { id: current.id },
          data: { ...data, activeAssignmentId },
        });
        await tx.employee.update({
          where: { id: current.employeeId },
          data: { authorizationEpoch: { increment: 1 } },
        });
        const dto = accountDto(changed);
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action: "SPENDING_ACCOUNT_UPDATED",
            entityType: "SpendingAccount",
            entityId: current.id,
            before: jsonObject(accountDto(current)),
            after: jsonObject(dto),
          },
        });
        return dto;
      });
    },
  };
}
