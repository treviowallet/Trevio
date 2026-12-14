import { z } from "zod";

const name = z.string().trim().normalize().min(1).max(100);
const description = z.string().trim().normalize().max(1000).nullable();
export const categoryCreateSchema = z.strictObject({ name, description: description.optional() });
export const categoryPatchSchema = z
  .strictObject({
    name: name.optional(),
    description: description.optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const categoryParamsSchema = z.strictObject({ id: z.uuid() });
export const categoryListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.uuid().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});
export const categoryResponseSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type CategoryCreate = z.infer<typeof categoryCreateSchema>;
export type CategoryPatch = z.infer<typeof categoryPatchSchema>;
export type CategoryList = z.infer<typeof categoryListSchema>;
