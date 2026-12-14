import { Temporal } from "@js-temporal/polyfill";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { lockMembership, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { formatUsdcTotal } from "../../utils/money.js";
import { systemClock, type Clock } from "../../utils/periods.js";
import { transactionResponseSchema, type TransactionQuery } from "./schemas.js";

// One row per business operation; failed/retried signatures are detail history.
const movements = Prisma.sql`WITH movements AS (
 SELECT 'EXPENSE_PAYMENT:'||e.id::text AS sort_id,e.id AS resource_id,e.company_id,e.treasury_id,e.employee_id,e.category_id,
 'EXPENSE_PAYMENT'::text AS kind,e.status::text AS status,e.amount_atomic,'OUT'::text AS direction,e.status='CONFIRMED' AS movement_confirmed,
 t.wallet_address AS source_wallet_address,e.recipient_wallet_address AS destination_wallet_address,e.merchant_name,
 coalesce(j.last_error,e.decline_code) AS pending_reason,e.created_at,e.settled_at
 FROM trevio.expenses e JOIN trevio.treasuries t ON t.company_id=e.company_id AND t.id=e.treasury_id
 LEFT JOIN trevio.payment_jobs j ON j.company_id=e.company_id AND j.expense_id=e.id
 UNION ALL
 SELECT 'SANDBOX_TOPUP:'||o.id::text,o.id,o.company_id,o.treasury_id,NULL::uuid,NULL::uuid,'SANDBOX_TOPUP',o.status::text,q.usdc_amount_atomic,'IN',o.status='COMPLETED',
 NULL::text,t.wallet_address,NULL::text,j.last_error,o.created_at,o.settled_at
 FROM trevio.topup_orders o JOIN trevio.topup_quotes q ON q.company_id=o.company_id AND q.id=o.quote_id
 JOIN trevio.treasuries t ON t.company_id=o.company_id AND t.id=o.treasury_id
 LEFT JOIN trevio.payment_jobs j ON j.company_id=o.company_id AND j.top_up_order_id=o.id
 UNION ALL
 SELECT 'TREASURY_DEPOSIT:'||b.id::text,b.id,b.company_id,b.treasury_id,NULL::uuid,NULL::uuid,'TREASURY_DEPOSIT',b.status::text,b.amount_atomic,'IN',true,
 b.source_wallet_address,b.destination_wallet_address,NULL::text,NULL::text,b.created_at,b.finalized_at
 FROM trevio.blockchain_transactions b WHERE b.kind='TREASURY_DEPOSIT' AND b.status='FINALIZED'
)`;
type Movement = {
  sort_id: string;
  resource_id: string;
  company_id: string;
  treasury_id: string;
  employee_id: string | null;
  category_id: string | null;
  kind: string;
  status: string;
  amount_atomic: bigint;
  direction: string;
  movement_confirmed: boolean;
  source_wallet_address: string | null;
  destination_wallet_address: string | null;
  merchant_name: string | null;
  pending_reason: string | null;
  created_at: Date;
  settled_at: Date | null;
};
function dto(row: Movement) {
  return transactionResponseSchema.parse({
    id: row.sort_id,
    resourceId: row.resource_id,
    kind: row.kind,
    treasuryId: row.treasury_id,
    employeeId: row.employee_id,
    categoryId: row.category_id,
    status: row.status,
    amount: formatUsdcTotal(row.amount_atomic),
    direction: row.direction,
    movementConfirmed: row.movement_confirmed,
    sourceWalletAddress: row.source_wallet_address,
    destinationWalletAddress: row.destination_wallet_address,
    merchantName: row.merchant_name,
    pendingReason: row.pending_reason,
    createdAt: row.created_at.toISOString(),
    settledAt: row.settled_at?.toISOString() ?? null,
  });
}

async function predicates(
  tx: Transaction,
  scope: CompanyScope,
  query: Partial<TransactionQuery>,
  now: Date,
) {
  await lockMembership(tx, scope, scope.role === "ADMIN");
  const company = await tx.company.findUniqueOrThrow({ where: { id: scope.companyId } });
  const clauses = [Prisma.sql`company_id=${scope.companyId}::uuid`];
  if (scope.role === "EMPLOYEE") {
    const employee = await tx.employee.findFirst({
      where: { companyId: scope.companyId, authUserId: scope.actorUserId },
    });
    if (!employee) throw new ApiError(403, "EMPLOYEE_REQUIRED", "Employee account is required");
    if (query.employeeId && query.employeeId !== employee.id)
      throw new ApiError(404, "NOT_FOUND", "Employee not found");
    clauses.push(Prisma.sql`employee_id=${employee.id}::uuid`);
    if (
      query.treasuryId &&
      !(await tx.spendingAccount.count({
        where: {
          companyId: scope.companyId,
          employeeId: employee.id,
          treasuryId: query.treasuryId,
        },
      })) &&
      !(await tx.expense.count({
        where: {
          companyId: scope.companyId,
          employeeId: employee.id,
          treasuryId: query.treasuryId,
        },
      }))
    )
      throw new ApiError(404, "NOT_FOUND", "Treasury not found");
  }
  for (const [name, id] of [
    ["treasury", query.treasuryId],
    ["employee", query.employeeId],
    ["category", query.categoryId],
  ] as const) {
    if (!id) continue;
    const found =
      name === "treasury"
        ? await tx.treasury.count({ where: { companyId: scope.companyId, id } })
        : name === "employee"
          ? await tx.employee.count({ where: { companyId: scope.companyId, id } })
          : await tx.category.count({ where: { companyId: scope.companyId, id } });
    if (!found) throw new ApiError(404, "NOT_FOUND", "Filter resource not found");
    clauses.push(Prisma.sql`${Prisma.raw(`${name}_id`)}=${id}::uuid`);
  }
  if (query.kind) clauses.push(Prisma.sql`kind=${query.kind}`);
  if (query.status) clauses.push(Prisma.sql`status=${query.status}`);
  let from = query.from ? new Date(query.from) : null,
    to = query.to ? new Date(query.to) : null;
  if (query.range) {
    const days = Number(query.range.slice(0, -1));
    from = new Date(
      Temporal.Instant.from(now.toISOString())
        .toZonedDateTimeISO(company.timezone)
        .subtract({ days: days - 1 })
        .startOfDay()
        .toInstant().epochMilliseconds,
    );
    to = now;
  }
  if (from) clauses.push(Prisma.sql`created_at>=${from}`);
  if (to) clauses.push(Prisma.sql`created_at<${to}`);
  return { where: Prisma.join(clauses, " AND "), timezone: company.timezone };
}

export function transactionService(prisma: PrismaClient, clock: Clock = systemClock) {
  return {
    async list(scope: CompanyScope, query: TransactionQuery, maximum = query.limit) {
      return prisma.$transaction(
        async (tx) => {
          const p = await predicates(tx, scope, query, clock());
          if (query.cursor) {
            const cursor = await tx.$queryRaw<{ sort_id: string }[]>(
              Prisma.sql`${movements} SELECT sort_id FROM movements WHERE ${p.where} AND sort_id=${query.cursor}`,
            );
            if (!cursor.length) throw new ApiError(404, "NOT_FOUND", "Cursor not found");
          }
          const after = query.cursor
            ? Prisma.sql`AND (created_at,sort_id)<(SELECT created_at,sort_id FROM movements WHERE ${p.where} AND sort_id=${query.cursor})`
            : Prisma.empty;
          const rows = await tx.$queryRaw<Movement[]>(
            Prisma.sql`${movements} SELECT * FROM movements WHERE ${p.where} ${after} ORDER BY created_at DESC,sort_id DESC LIMIT ${maximum + 1}`,
          );
          return {
            timezone: p.timezone,
            items: rows.slice(0, maximum).map(dto),
            nextCursor: rows.length > maximum ? rows[maximum - 1].sort_id : null,
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
    async detail(scope: CompanyScope, id: string) {
      return prisma.$transaction(
        async (tx) => {
          const p = await predicates(tx, scope, {}, clock());
          const [row] = await tx.$queryRaw<Movement[]>(
            Prisma.sql`${movements} SELECT * FROM movements WHERE ${p.where} AND sort_id=${id}`,
          );
          if (!row) throw new ApiError(404, "NOT_FOUND", "Transaction not found");
          const attempts = await tx.blockchainTransaction.findMany({
            where: {
              companyId: scope.companyId,
              kind: row.kind as "EXPENSE_PAYMENT" | "SANDBOX_TOPUP" | "TREASURY_DEPOSIT",
              ...(row.kind === "EXPENSE_PAYMENT"
                ? { expenseId: row.resource_id }
                : row.kind === "SANDBOX_TOPUP"
                  ? { topUpOrderId: row.resource_id }
                  : { id: row.resource_id }),
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              signature: true,
              status: true,
              failureCode: true,
              slot: true,
              instructionIndex: true,
            },
          });
          return {
            ...dto(row),
            attempts: attempts.map((attempt) => ({
              ...attempt,
              slot: attempt.slot?.toString() ?? null,
            })),
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
  };
}
