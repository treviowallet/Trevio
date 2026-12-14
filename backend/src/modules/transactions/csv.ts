import type { z } from "zod";
import type { transactionResponseSchema } from "./schemas.js";

export const CSV_MAX_ROWS = 10000;
export function csvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const safe = /^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}
export function transactionCsv(items: z.infer<typeof transactionResponseSchema>[]) {
  const columns = [
    "id",
    "kind",
    "status",
    "treasuryId",
    "employeeId",
    "categoryId",
    "amount",
    "direction",
    "movementConfirmed",
    "createdAt",
    "settledAt",
    "merchantName",
    "sourceWalletAddress",
    "destinationWalletAddress",
  ] as const;
  return (
    [
      columns.map(csvCell).join(","),
      ...items.map((item) => columns.map((key) => csvCell(item[key])).join(",")),
    ].join("\r\n") + "\r\n"
  );
}
