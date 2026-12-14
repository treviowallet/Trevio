import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();
const phone = text(32).refine((v) => {
  const digits = v.replace(/\D/g, "");
  return /^[+\d\s().-]+$/.test(v) && digits.length >= 7 && digits.length <= 15;
}, "Provide a phone number including area code");
export const userProfileSchema = z.strictObject({
  fullName: text(120),
  jobTitle: optionalText(120),
  phone: z
    .union([phone, z.literal(""), z.null()])
    .optional()
    .transform((v) => v || null),
});
export const registrationDetailsSchema = z
  .strictObject({
    countryCode: z.string().regex(/^[A-Z]{2}$/),
    taxId: text(40),
    businessEmail: z
      .email()
      .max(320)
      .transform((v) => v.trim().toLowerCase()),
    businessPhone: phone,
    addressLine1: text(200),
    addressLine2: optionalText(200),
    city: text(120),
    region: text(120),
    postalCode: text(24),
    website: z
      .union([
        z
          .url()
          .max(300)
          .refine((v) => /^https?:\/\//.test(v)),
        z.literal(""),
        z.null(),
      ])
      .optional()
      .transform((v) => v || null),
    industry: optionalText(120),
  })
  .superRefine((value, ctx) => {
    // Syntax only, not registry verification. Accept numeric and alphanumeric CNPJ.
    if (
      value.countryCode === "BR" &&
      !/^[A-Z0-9]{12}\d{2}$/.test(value.taxId.replace(/[./\-\s]/g, "").toUpperCase())
    )
      ctx.addIssue({ code: "custom", path: ["taxId"], message: "Provide a complete CNPJ" });
  });
export type RegistrationDetails = z.output<typeof registrationDetailsSchema>;
// Response encoding must not run input-only Zod transforms.
export const userProfileResponseSchema = z.object({
  fullName: z.string(),
  jobTitle: z.string().nullable(),
  phone: z.string().nullable(),
});
export const registrationDetailsResponseSchema = z.object({
  countryCode: z.string(),
  taxId: z.string(),
  businessEmail: z.string(),
  businessPhone: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string().nullable().optional(),
  city: z.string(),
  region: z.string(),
  postalCode: z.string(),
  website: z.string().nullable().optional(),
  industry: z.string().nullable().optional(),
});
