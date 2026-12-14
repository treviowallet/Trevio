import { z } from "zod";
import { resourceIdSchema } from "../../utils/resource-id.js";
import { policyCreateSchema, periodTransitionSchema } from "../policies/schemas.js";

const name = z.string().trim().normalize().min(1).max(100);
export const employeeEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(320));
const metadata = z.string().trim().normalize().max(100).nullable();
export const employeeCreateSchema = z
  .strictObject({
    name,
    email: employeeEmailSchema,
    department: metadata.optional(),
    jobTitle: metadata.optional(),
    treasuryId: resourceIdSchema,
    spendingAccountName: name.optional(),
    policyId: resourceIdSchema.optional(),
    policy: policyCreateSchema.optional(),
  })
  .refine((value) => Boolean(value.policyId) !== Boolean(value.policy), {
    message: "Provide exactly one policyId or policy",
  });
export const employeePatchSchema = z
  .strictObject({
    name: name.optional(),
    email: employeeEmailSchema.optional(),
    department: metadata.optional(),
    jobTitle: metadata.optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
    policyId: resourceIdSchema.optional(),
    periodTransition: periodTransitionSchema.optional(),
  })
  .refine((value) => Object.keys(value).some((key) => key !== "periodTransition"));
export const employeeParamsSchema = z.strictObject({ id: resourceIdSchema });
export const employeeListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: resourceIdSchema.optional(),
  status: z.enum(["INVITED", "ACTIVE", "INACTIVE"]).optional(),
});
export const accountPatchSchema = z
  .strictObject({
    name: name.optional(),
    treasuryId: resourceIdSchema.optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const accountListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: resourceIdSchema.optional(),
  employeeId: resourceIdSchema.optional(),
});
export const accountResponseSchema = z.strictObject({
  id: z.uuid(),
  employeeId: z.uuid(),
  treasuryId: z.uuid(),
  activeAssignmentId: z.uuid().nullable(),
  name: z.string(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const employeeResponseSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  department: z.string().nullable(),
  jobTitle: z.string().nullable(),
  status: z.enum(["INVITED", "ACTIVE", "INACTIVE"]),
  policyId: z.uuid().nullable(),
  spendingAccount: accountResponseSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type EmployeeCreate = z.infer<typeof employeeCreateSchema>;
export type EmployeePatch = z.infer<typeof employeePatchSchema>;
export type EmployeeList = z.infer<typeof employeeListSchema>;
export type AccountPatch = z.infer<typeof accountPatchSchema>;
export type AccountList = z.infer<typeof accountListSchema>;
