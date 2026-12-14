import { z } from "zod";
import { usdcLimitSchema } from "../../utils/money.js";
import { resourceIdSchema } from "../../utils/resource-id.js";

const limit = usdcLimitSchema.nullable();
export const budgetCreateSchema = z.strictObject({
  categoryId: resourceIdSchema,
  treasuryId: resourceIdSchema,
  monthlyLimit: limit,
});
export const budgetPatchSchema = z
  .strictObject({
    monthlyLimit: limit.optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const budgetParamsSchema = z.strictObject({ id: resourceIdSchema });
export const budgetListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: resourceIdSchema.optional(),
  treasuryId: resourceIdSchema.optional(),
  categoryId: resourceIdSchema.optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});
export const budgetResponseSchema = z.strictObject({
  id: z.uuid(),
  categoryId: z.uuid(),
  treasuryId: z.uuid(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  monthlyLimit: z.string().nullable(),
  spentThisPeriod: z.string(),
  reservedThisPeriod: z.string(),
  pendingFromPreviousPeriods: z.string(),
  remaining: z.string().nullable(),
  deficit: z.string(),
  indicator: z.enum(["UNLIMITED", "EXCEEDED", "AT_LIMIT", "NEAR_LIMIT", "WITHIN_LIMIT"]),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type BudgetCreate = z.infer<typeof budgetCreateSchema>;
export type BudgetPatch = z.infer<typeof budgetPatchSchema>;
export type BudgetList = z.infer<typeof budgetListSchema>;
