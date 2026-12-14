import { z } from "zod";
import { brlAmountSchema } from "../../utils/money.js";
import { resourceIdSchema } from "../../utils/resource-id.js";

export const quoteCreateSchema = z.strictObject({
  treasuryId: resourceIdSchema,
  fiatAmount: brlAmountSchema,
});
export const quoteResponseSchema = z.strictObject({
  id: z.uuid(),
  treasuryId: z.uuid(),
  mode: z.literal("SANDBOX"),
  fiatCurrency: z.literal("BRL"),
  fiatAmount: z.string(),
  networkFee: z.string(),
  serviceFee: z.string(),
  exchangeRate: z.string(),
  usdcAmount: z.string(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export type QuoteCreate = z.infer<typeof quoteCreateSchema>;
export const orderCreateSchema = z.strictObject({ quoteId: resourceIdSchema });
export const orderParamsSchema = z.strictObject({ id: resourceIdSchema });
export const orderResponseSchema = z.strictObject({
  id: z.uuid(),
  treasuryId: z.uuid(),
  mode: z.literal("SANDBOX"),
  quote: quoteResponseSchema,
  providerReference: z.string(),
  pixPayload: z.string(),
  status: z.enum([
    "AWAITING_PAYMENT",
    "PAYMENT_CONFIRMED",
    "DELIVERING",
    "COMPLETED",
    "EXPIRED",
    "CANCELLED",
    "DELIVERY_FAILED",
  ]),
  paymentExpiresAt: z.iso.datetime(),
  paidAt: z.iso.datetime().nullable(),
  settledAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type OrderCreate = z.infer<typeof orderCreateSchema>;
export const orderDetailSchema = orderResponseSchema.extend({
  pendingReason: z.string().nullable(),
  attempts: z.array(
    z.strictObject({
      id: z.uuid(),
      signature: z.string(),
      status: z.enum(["PREPARED", "SUBMITTED", "FINALIZED", "FAILED", "EXPIRED"]),
      failureCode: z.string().nullable(),
    }),
  ),
});
export const eventCreateSchema = z.strictObject({
  eventId: z
    .string()
    .min(1)
    .max(200)
    .regex(/^[A-Za-z0-9_-]+$/),
  type: z.literal("PAYMENT_CONFIRMED"),
  fiatAmount: brlAmountSchema,
});
export const eventResponseSchema = z.strictObject({
  eventId: z.string(),
  status: z.enum(["PROCESSED", "REQUIRES_RECONCILIATION"]),
  orderId: z.uuid(),
  orderStatus: orderResponseSchema.shape.status,
});
