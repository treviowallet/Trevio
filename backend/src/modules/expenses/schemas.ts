import { isAddress } from "@solana/kit";
import { z } from "zod";
import { usdcAmountSchema } from "../../utils/money.js";
import { resourceIdSchema } from "../../utils/resource-id.js";

const status = z.enum([
  "REQUESTED",
  "APPROVED",
  "SUBMITTING",
  "SUBMITTED",
  "CONFIRMED",
  "DECLINED",
  "CANCELLED",
  "FAILED",
]);
export const expenseCreateSchema = z.strictObject({
  spendingAccountId: resourceIdSchema,
  categoryId: resourceIdSchema,
  amount: usdcAmountSchema,
  recipientWalletAddress: z.string().refine(isAddress, "Invalid Solana wallet address"),
  merchantName: z.string().trim().normalize().min(1).max(100).nullable().default(null),
  description: z.string().trim().normalize().max(1000).nullable().default(null),
});
export const expenseParamsSchema = z.strictObject({ id: resourceIdSchema });
export const expenseOptionsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(100),
  accountCursor: resourceIdSchema.optional(),
  categoryCursor: resourceIdSchema.optional(),
});
export const expenseOptionsResponseSchema = z.strictObject({
  accounts: z.array(
    z.strictObject({
      id: z.uuid(),
      name: z.string(),
      employeeId: z.uuid(),
      treasuryId: z.uuid(),
      network: z.enum(["devnet", "mainnet"]),
      treasuryName: z.string(),
    }),
  ),
  categories: z.array(z.strictObject({ id: z.uuid(), name: z.string() })),
  nextAccountCursor: z.uuid().nullable(),
  nextCategoryCursor: z.uuid().nullable(),
});
export const expenseListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: resourceIdSchema.optional(),
  status: status.optional(),
  employeeId: resourceIdSchema.optional(),
  treasuryId: resourceIdSchema.optional(),
  categoryId: resourceIdSchema.optional(),
});
export const expenseResponseSchema = z.strictObject({
  id: z.uuid(),
  employeeId: z.uuid(),
  spendingAccountId: z.uuid(),
  spendingAccountAssignmentId: z.uuid(),
  treasuryId: z.uuid(),
  categoryId: z.uuid(),
  categoryBudgetId: z.uuid(),
  amount: z.string(),
  recipientWalletAddress: z.string(),
  merchantName: z.string().nullable(),
  description: z.string().nullable(),
  status,
  policyId: z.uuid().nullable(),
  policyVersion: z.number().int().nullable(),
  evaluationId: z.uuid().nullable(),
  code: z.string().nullable(),
  reason: z.string().nullable(),
  pendingReason: z.string().nullable(),
  reservedAt: z.iso.datetime().nullable(),
  settledAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ExpenseCreate = z.infer<typeof expenseCreateSchema>;
export type ExpenseList = z.infer<typeof expenseListSchema>;
