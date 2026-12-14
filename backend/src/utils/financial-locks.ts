import { setTimeout as delay } from "node:timers/promises";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import type { Transaction } from "../plugins/database.js";
import { ApiError } from "../plugins/errors.js";

export type FinancialLocks = {
  companyId: string;
  treasuryIds: string[];
  employeeIds?: string[];
  budgetIds?: string[];
};
const sorted = (ids: string[]) => [...new Set(ids.map((id) => id.toLowerCase()))].sort();

export async function lockFinancialRows(tx: Transaction, locks: FinancialLocks) {
  const company = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM trevio.companies WHERE id=${locks.companyId}::uuid FOR SHARE`;
  if (!company.length) throw new ApiError(404, "NOT_FOUND", "Company not found");
  // Only these fixed identifiers are accepted; all values remain parameters.
  for (const [table, input] of [
    ["treasuries", locks.treasuryIds],
    ["employees", locks.employeeIds ?? []],
    ["category_budgets", locks.budgetIds ?? []],
  ] as const) {
    const ids = sorted([...input]);
    if (!ids.length) continue;
    const rows = await tx.$queryRaw<{ id: string }[]>(
      Prisma.sql`SELECT id FROM ${Prisma.raw(`trevio.${table}`)} WHERE company_id=${locks.companyId}::uuid AND id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`,
    );
    if (rows.length !== ids.length)
      throw new ApiError(404, "NOT_FOUND", "Financial resource not found");
  }
}
function retryable(error: unknown): boolean {
  if (typeof error !== "object" || !error) return false;
  const value = error as {
    code?: string;
    meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string } } };
  };
  return (
    ["P2034", "40P01", "40001"].includes(value.code ?? "") ||
    ["40P01", "40001"].includes(value.meta?.code ?? "") ||
    ["40P01", "40001"].includes(value.meta?.driverAdapterError?.cause?.originalCode ?? "")
  );
}
export async function financialTransaction<T>(
  prisma: PrismaClient,
  locks: FinancialLocks,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return retryFinancialOperation(() =>
    prisma.$transaction(
      async (tx) => {
        await lockFinancialRows(tx, locks);
        return work(tx);
      },
      { isolationLevel: "ReadCommitted" },
    ),
  );
}

// Retry the complete operation, including an idempotency transaction when present.
export async function retryFinancialOperation<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!retryable(error) || attempt >= 2) throw error;
      await delay(5 * 2 ** attempt + Math.floor(Math.random() * 10));
    }
  }
}
