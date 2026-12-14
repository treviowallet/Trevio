import { z } from "zod";
import { isIanaTimezone } from "../../utils/periods.js";
import { registrationDetailsSchema } from "./registration-schemas.js";

export const companyCreateSchema = z
  .object({
    legalName: z.string().trim().min(1).max(200),
    displayName: z.string().trim().min(1).max(200),
    timezone: z.string().refine(isIanaTimezone, "Invalid IANA timezone"),
    registrationDetails: registrationDetailsSchema.optional(),
  })
  .strict();
export const companyPatchSchema = companyCreateSchema
  .omit({ registrationDetails: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Provide a changed field");
export const companyResponseSchema = companyCreateSchema
  .omit({ registrationDetails: true })
  .extend({
    accessStatus: z.enum(["PENDING", "APPROVED", "REJECTED", "SUSPENDED"]),
    accessVersion: z.number().int().positive(),
    id: z.uuid(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  });
export type CompanyCreate = z.output<typeof companyCreateSchema>;
export type CompanyPatch = z.output<typeof companyPatchSchema>;
