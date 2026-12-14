import { z } from "zod";
import { resourceIdSchema } from "../../utils/resource-id.js";
export const movementKinds = ["EXPENSE_PAYMENT", "SANDBOX_TOPUP", "TREASURY_DEPOSIT"] as const;
export const transactionIdSchema = z
  .string()
  .regex(/^(EXPENSE_PAYMENT|SANDBOX_TOPUP|TREASURY_DEPOSIT):[0-9a-f-]{36}$/)
  .refine((value) => z.uuid().safeParse(value.split(":")[1]).success);
export const transactionQuerySchema = z
  .strictObject({
    treasuryId: resourceIdSchema.optional(),
    employeeId: resourceIdSchema.optional(),
    categoryId: resourceIdSchema.optional(),
    kind: z.enum(movementKinds).optional(),
    status: z
      .enum([
        "REQUESTED",
        "APPROVED",
        "SUBMITTING",
        "SUBMITTED",
        "CONFIRMED",
        "DECLINED",
        "CANCELLED",
        "FAILED",
        "AWAITING_PAYMENT",
        "PAYMENT_CONFIRMED",
        "DELIVERING",
        "COMPLETED",
        "EXPIRED",
        "DELIVERY_FAILED",
        "FINALIZED",
      ])
      .optional(),
    range: z.enum(["7D", "30D", "90D"]).optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: transactionIdSchema.optional(),
  })
  .refine((value) => !(value.range && (value.from || value.to)), {
    message: "Use range or explicit dates",
  })
  .refine((value) => !value.from || !value.to || new Date(value.from) < new Date(value.to), {
    message: "from must precede to",
  });
export const transactionResponseSchema = z.strictObject({
  id: transactionIdSchema,
  resourceId: z.uuid(),
  kind: z.enum(movementKinds),
  treasuryId: z.uuid(),
  employeeId: z.uuid().nullable(),
  categoryId: z.uuid().nullable(),
  status: z.string(),
  amount: z.string(),
  direction: z.enum(["IN", "OUT"]),
  movementConfirmed: z.boolean(),
  sourceWalletAddress: z.string().nullable(),
  destinationWalletAddress: z.string().nullable(),
  merchantName: z.string().nullable(),
  pendingReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  settledAt: z.iso.datetime().nullable(),
});
export const transactionListResponseSchema = z.strictObject({
  timezone: z.string(),
  items: z.array(transactionResponseSchema),
  nextCursor: transactionIdSchema.nullable(),
});
export const transactionDetailSchema = transactionResponseSchema.extend({
  attempts: z.array(
    z.strictObject({
      id: z.uuid(),
      signature: z.string(),
      status: z.string(),
      failureCode: z.string().nullable(),
      slot: z.string().nullable(),
      instructionIndex: z.number().int().nullable(),
    }),
  ),
});
export type TransactionQuery = z.infer<typeof transactionQuerySchema>;
export const transactionExportSchema = transactionQuerySchema.safeExtend({
  maxRows: z.coerce.number().int().min(1).max(10000).default(10000),
});
