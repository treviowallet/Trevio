import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import type { Environment } from "../../config/env.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import {
  quoteCreateSchema,
  quoteResponseSchema,
  orderCreateSchema,
  orderResponseSchema,
  orderParamsSchema,
  eventCreateSchema,
  eventResponseSchema,
} from "./schemas.js";
import { topupService } from "./service.js";
import { processSandboxEvent } from "./events.js";
import { pixSandboxGateway } from "../../gateways/pix-sandbox.js";
import { parseBrl } from "../../utils/money.js";
import { ApiError } from "../../plugins/errors.js";
import { orderDto } from "./service.js";
import { orderDetailSchema } from "./schemas.js";

export function registerTopups(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  env: Environment,
) {
  if (env.PIX_MODE !== "sandbox" || env.SOLANA_NETWORK !== "devnet") return;
  const routes = app.withTypeProvider<ZodTypeProvider>(),
    access = accessControl(auth, prisma),
    service = topupService(prisma, env);
  routes.get(
    "/topup-orders/:id",
    { schema: { params: orderParamsSchema, response: { 200: orderDetailSchema } } },
    async (request) => {
      const scope = await access.admin(request);
      const order = await prisma.topUpOrder.findFirst({
        where: { companyId: scope.companyId, id: request.params.id },
      });
      if (!order) throw new ApiError(404, "NOT_FOUND", "Order not found");
      const quote = await prisma.topUpQuote.findFirstOrThrow({
        where: { companyId: scope.companyId, id: order.quoteId },
      });
      const job = await prisma.paymentJob.findFirst({
        where: { companyId: scope.companyId, topUpOrderId: order.id },
      });
      const attempts = await prisma.blockchainTransaction.findMany({
        where: { companyId: scope.companyId, topUpOrderId: order.id, kind: "SANDBOX_TOPUP" },
        select: { id: true, signature: true, status: true, failureCode: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return { ...orderDto(order, quote), pendingReason: job?.lastError ?? null, attempts };
    },
  );
  if (env.PIX_MODE === "sandbox")
    routes.post(
      "/sandbox/topup-orders/:id/events",
      {
        schema: {
          params: orderParamsSchema,
          body: eventCreateSchema,
          response: { 200: eventResponseSchema },
        },
      },
      async (request) => {
        const scope = await access.admin(request);
        const order = await prisma.topUpOrder.findFirst({
          where: { companyId: scope.companyId, id: request.params.id },
        });
        if (!order) throw new ApiError(404, "NOT_FOUND", "Order not found");
        const envelope = pixSandboxGateway(env).envelope({
          origin: "trevio-pix-sandbox",
          mode: "SANDBOX",
          type: request.body.type,
          eventId: request.body.eventId,
          companyId: scope.companyId,
          orderId: order.id,
          providerReference: order.providerReference,
          currency: "BRL",
          fiatAmountCents: parseBrl(request.body.fiatAmount).toString(),
        });
        return processSandboxEvent(prisma, env, scope, envelope);
      },
    );
  routes.post(
    "/topup-orders",
    { schema: { body: orderCreateSchema, response: { 201: orderResponseSchema } } },
    async (request, reply) => {
      const scope = await access.admin(request);
      const key = request.headers["idempotency-key"];
      const result = await service.createOrder(
        scope,
        request.body,
        typeof key === "string" ? key : "",
      );
      return reply.code(201).send(orderResponseSchema.parse(result.response));
    },
  );
  routes.post(
    "/topup-quotes",
    { schema: { body: quoteCreateSchema, response: { 201: quoteResponseSchema } } },
    async (request, reply) =>
      reply.code(201).send(await service.createQuote(await access.admin(request), request.body)),
  );
}
