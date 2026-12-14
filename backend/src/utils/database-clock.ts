import type { Transaction } from "../plugins/database.js";

// Scheduling and lease comparisons share PostgreSQL's clock, independently of
// the API's business clock. Read explicitly rather than relying on ORM defaults.
export async function databaseTime(tx: Transaction): Promise<Date> {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS "now"`;
  return row.now;
}
