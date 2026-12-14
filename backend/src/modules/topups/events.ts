import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { lockMembership, requireAdmin, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { pixSandboxGateway } from "../../gateways/pix-sandbox.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { databaseTime } from "../../utils/database-clock.js";
import { payloadHash } from "../../utils/idempotency.js";
import { jsonObject } from "../../utils/json.js";
import { requireSandboxMode } from "./mode.js";

export async function processSandboxEvent(
  prisma: PrismaClient,
  env: Environment,
  scope: CompanyScope,
  envelope: unknown,
) {
  requireSandboxMode(env);
  requireAdmin(scope);
  const payload = pixSandboxGateway(env).verify(envelope);
  if (payload.companyId !== scope.companyId)
    throw new ApiError(404, "NOT_FOUND", "Order not found");
  const order = await prisma.topUpOrder.findFirst({
    where: { companyId: scope.companyId, id: payload.orderId },
  });
  if (!order) throw new ApiError(404, "NOT_FOUND", "Order not found");
  const requestHash = payloadHash(payload);
  const replay = async () => {
    const event = await prisma.sandboxEvent.findUnique({ where: { eventId: payload.eventId } });
    if (!event) return null;
    if (
      event.companyId !== scope.companyId ||
      event.topUpOrderId !== order.id ||
      event.requestHash !== requestHash
    )
      throw new ApiError(409, "SANDBOX_EVENT_CONFLICT", "Event ID was used with different content");
    const current = await prisma.topUpOrder.findFirstOrThrow({
      where: { companyId: scope.companyId, id: order.id },
    });
    return {
      eventId: event.eventId,
      status: event.status,
      orderId: order.id,
      orderStatus: current.status,
    };
  };
  const previous = await replay();
  if (previous) return previous;
  try {
    return await financialTransaction(
      prisma,
      { companyId: scope.companyId, treasuryIds: [order.treasuryId] },
      async (tx) => {
        await lockMembership(tx, scope, true);
        await tx.$queryRaw`SELECT id FROM trevio.topup_orders WHERE company_id=${scope.companyId}::uuid AND id=${order.id}::uuid FOR UPDATE`;
        const current = await tx.topUpOrder.findFirstOrThrow({
          where: { companyId: scope.companyId, id: order.id },
        });
        const quote = await tx.topUpQuote.findFirstOrThrow({
          where: { companyId: scope.companyId, id: current.quoteId },
        });
        const now = await databaseTime(tx);
        const compatible =
          current.providerReference === payload.providerReference &&
          quote.fiatAmountCents.toString() === payload.fiatAmountCents;
        const eligible =
          compatible &&
          (current.paidAt !== null ||
            (current.status === "AWAITING_PAYMENT" && current.paymentExpiresAt > now));
        const status = eligible ? "PROCESSED" : "REQUIRES_RECONCILIATION";
        const event = await tx.sandboxEvent.create({
          data: {
            companyId: scope.companyId,
            topUpOrderId: current.id,
            eventId: payload.eventId,
            requestHash,
            payload: jsonObject(payload),
            status,
          },
        });
        let updated = current;
        if (eligible && !current.paidAt) {
          updated = await tx.topUpOrder.update({
            where: { id: current.id },
            data: { paidAt: now, status: "PAYMENT_CONFIRMED" },
          });
          await tx.paymentJob.create({
            data: { companyId: scope.companyId, topUpOrderId: current.id, nextRunAt: now },
          });
        } else if (
          !eligible &&
          !current.paidAt &&
          current.status === "AWAITING_PAYMENT" &&
          current.paymentExpiresAt <= now
        ) {
          updated = await tx.topUpOrder.update({
            where: { id: current.id },
            data: { status: "EXPIRED" },
          });
        }
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action:
              eligible && !current.paidAt
                ? "TOPUP_PAYMENT_CONFIRMED"
                : "TOPUP_SANDBOX_EVENT_RECORDED",
            entityType: "TopUpOrder",
            entityId: current.id,
            before: { status: current.status },
            after: { eventId: event.eventId, status: updated.status, result: status },
          },
        });
        return {
          eventId: event.eventId,
          status: event.status,
          orderId: current.id,
          orderStatus: updated.status,
        };
      },
    );
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      const winner = await replay();
      if (winner) return winner;
    }
    throw error;
  }
}
