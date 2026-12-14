import { z } from "zod";
import { MAX_ATOMIC, parseUsdc, usdcLimitSchema } from "../../utils/money.js";
import { resourceIdSchema } from "../../utils/resource-id.js";

const name = z.string().trim().normalize().min(1).max(100);
const periodType = z.enum(["MONTHLY", "WEEKLY", "ONE_TIME"]);
const categories = z
  .array(resourceIdSchema)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length);
export const periodTransitionSchema = z.strictObject({ preserveConsumption: z.literal(true) });
const shape = {
  name,
  periodType,
  periodLimit: usdcLimitSchema,
  overageAllowance: usdcLimitSchema,
  singleTransactionLimit: usdcLimitSchema.nullable(),
  dailyLimit: usdcLimitSchema.nullable(),
  allowedCategoryIds: categories,
};
export const policyCreateSchema = z
  .strictObject({
    ...shape,
    periodType: periodType.default("MONTHLY"),
    overageAllowance: usdcLimitSchema.default("0"),
    singleTransactionLimit: usdcLimitSchema.nullable().default(null),
    dailyLimit: usdcLimitSchema.nullable().default(null),
  })
  .refine(
    (value) => {
      try {
        return (
          parseUsdc(value.periodLimit, true) + parseUsdc(value.overageAllowance, true) <= MAX_ATOMIC
        );
      } catch {
        return false;
      }
    },
    { message: "Combined period ceiling is too large" },
  );
export const policyPatchSchema = z
  .strictObject({
    name: name.optional(),
    periodType: periodType.optional(),
    periodLimit: usdcLimitSchema.optional(),
    overageAllowance: usdcLimitSchema.optional(),
    singleTransactionLimit: usdcLimitSchema.nullable().optional(),
    dailyLimit: usdcLimitSchema.nullable().optional(),
    allowedCategoryIds: categories.optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
    periodTransition: periodTransitionSchema.optional(),
  })
  .refine((value) => Object.keys(value).some((key) => key !== "periodTransition"));
export const policyParamsSchema = z.strictObject({ id: resourceIdSchema });
export const policyListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: resourceIdSchema.optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});
export const policyResponseSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  version: z.number().int(),
  periodType,
  periodLimit: z.string(),
  overageAllowance: z.string(),
  effectivePeriodLimit: z.string(),
  singleTransactionLimit: z.string().nullable(),
  dailyLimit: z.string().nullable(),
  allowedCategoryIds: z.array(z.uuid()),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type PolicyCreate = z.infer<typeof policyCreateSchema>;
export type PolicyPatch = z.infer<typeof policyPatchSchema>;
export type PolicyList = z.infer<typeof policyListSchema>;
export type PeriodTransitionInput = z.infer<typeof periodTransitionSchema>;
