import type { Employee, SpendingPolicy } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { ApiError } from "../../plugins/errors.js";
import {
  contains,
  dailyPeriod,
  policyPeriod,
  type Period,
  type PeriodType,
} from "../../utils/periods.js";
import type { PeriodTransitionInput } from "./schemas.js";

export async function recordPeriodTransition(
  tx: Transaction,
  employee: Employee,
  from: PeriodType,
  to: PeriodType,
  timezone: string,
  now: Date,
  acknowledgement?: PeriodTransitionInput,
) {
  if (from === to) return;
  if (!acknowledgement?.preserveConsumption)
    throw new ApiError(
      409,
      "PERIOD_TRANSITION_REQUIRED",
      "Confirm a period transition preserving historical consumption",
    );
  const source = policyPeriod(from, timezone, () => now, employee.createdAt);
  const target = policyPeriod(to, timezone, () => now, employee.createdAt);
  const guardUntil =
    source.end && target.end
      ? new Date(Math.max(source.end.getTime(), target.end.getTime()))
      : null;
  return tx.employeePeriodTransition.create({
    data: {
      companyId: employee.companyId,
      employeeId: employee.id,
      fromPeriodType: from,
      toPeriodType: to,
      sourcePeriodStart: source.start,
      sourcePeriodEnd: source.end,
      targetPeriodStart: target.start,
      targetPeriodEnd: target.end,
      effectiveAt: now,
      guardUntil,
    },
  });
}

export async function employeeConsumption(
  tx: Transaction,
  employee: Employee,
  policy: SpendingPolicy,
  timezone: string,
  now: Date,
) {
  const period = policyPeriod(policy.periodType, timezone, () => now, employee.createdAt);
  const day = dailyPeriod(timezone, () => now);
  const transitions = await tx.employeePeriodTransition.findMany({
    where: {
      companyId: employee.companyId,
      employeeId: employee.id,
      effectiveAt: { lte: now },
      OR: [{ guardUntil: null }, { guardUntil: { gt: now } }],
    },
  });
  const windows: Period[] = [
    period,
    ...transitions.flatMap((transition) => [
      { start: transition.sourcePeriodStart, end: transition.sourcePeriodEnd },
      { start: transition.targetPeriodStart, end: transition.targetPeriodEnd },
    ]),
  ];
  const reservations = await tx.expenseReservation.findMany({
    where: {
      companyId: employee.companyId,
      employeeId: employee.id,
      status: { in: ["ACTIVE", "CONSUMED"] },
    },
    include: { expense: { select: { reservedAt: true } } },
  });
  let committed = 0n;
  let dailyCommitted = 0n;
  // Each reservation is visited once even if it belongs to several overlapping windows.
  for (const reservation of reservations) {
    const authorizedAt = reservation.expense.reservedAt;
    if (!authorizedAt)
      throw new ApiError(
        409,
        "FINANCIAL_HISTORY_REVIEW_REQUIRED",
        "Historical authorization time needs review",
      );
    if (reservation.status === "ACTIVE" || windows.some((window) => contains(window, authorizedAt)))
      committed += reservation.amountAtomic;
    if (
      reservation.dailyPeriodStart.getTime() === day.start.getTime() &&
      reservation.dailyPeriodEnd.getTime() === day.end!.getTime()
    )
      dailyCommitted += reservation.amountAtomic;
  }
  return { period, day, windows, committed, dailyCommitted };
}

// Caller holds Treasury→Employee→Budget locks. Policies are then locked in ID order.
export async function assignEmployeePolicy(
  tx: Transaction,
  employee: Employee,
  targetId: string,
  timezone: string,
  now: Date,
  acknowledgement?: PeriodTransitionInput,
) {
  const ids = [
    ...new Set([employee.activePolicyId, targetId].filter((id): id is string => Boolean(id))),
  ].sort();
  for (const id of ids)
    await tx.$queryRaw`SELECT id FROM trevio.spending_policies WHERE company_id=${employee.companyId}::uuid AND id=${id}::uuid FOR SHARE`;
  const target = await tx.spendingPolicy.findFirst({
    where: { companyId: employee.companyId, id: targetId },
  });
  if (!target) throw new ApiError(404, "NOT_FOUND", "Policy not found");
  if (target.status !== "ACTIVE") throw new ApiError(409, "POLICY_INACTIVE", "Policy is inactive");
  const source = employee.activePolicyId
    ? await tx.spendingPolicy.findFirst({
        where: { companyId: employee.companyId, id: employee.activePolicyId },
      })
    : null;
  if (source)
    await recordPeriodTransition(
      tx,
      employee,
      source.periodType,
      target.periodType,
      timezone,
      now,
      acknowledgement,
    );
  return tx.employee.update({
    where: { companyId_id: { companyId: employee.companyId, id: employee.id } },
    data: { activePolicyId: target.id, authorizationEpoch: { increment: 1 } },
  });
}
