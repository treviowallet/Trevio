import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import { payloadHash } from "../utils/idempotency.js";
import { ApiError } from "../plugins/errors.js";

export const sandboxPayloadSchema = z.strictObject({
  origin: z.literal("trevio-pix-sandbox"),
  mode: z.literal("SANDBOX"),
  type: z.literal("PAYMENT_CONFIRMED"),
  eventId: z.string().min(1).max(200),
  companyId: z.uuid(),
  orderId: z.uuid(),
  providerReference: z.string().min(1),
  currency: z.literal("BRL"),
  fiatAmountCents: z
    .string()
    .regex(/^[1-9]\d*$/)
    .max(19),
});
export type SandboxPayload = z.infer<typeof sandboxPayloadSchema>;
export function pixSandboxGateway(env: Environment) {
  const signature = (payload: SandboxPayload) =>
    createHmac("sha256", env.PIX_SANDBOX_EVENT_SECRET).update(payloadHash(payload)).digest("hex");
  return {
    envelope(payload: SandboxPayload) {
      if (env.PIX_MODE !== "sandbox") throw new ApiError(404, "NOT_FOUND", "Sandbox is disabled");
      return { payload: sandboxPayloadSchema.parse(payload), signature: signature(payload) };
    },
    verify(input: unknown): SandboxPayload {
      const envelope = z
        .strictObject({
          payload: sandboxPayloadSchema,
          signature: z.string().regex(/^[0-9a-f]{64}$/),
        })
        .safeParse(input);
      if (
        env.PIX_MODE !== "sandbox" ||
        !envelope.success ||
        !timingSafeEqual(
          Buffer.from(envelope.data.signature, "hex"),
          Buffer.from(signature(envelope.data.payload), "hex"),
        )
      )
        throw new ApiError(401, "INVALID_SANDBOX_EVENT", "Invalid sandbox event");
      return envelope.data.payload;
    },
  };
}
