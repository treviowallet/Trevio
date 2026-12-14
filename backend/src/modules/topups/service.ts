import type { Environment } from "../../config/env.js";
import { randomUUID } from "node:crypto";
import type { PrismaClient, TopUpQuote, TopUpOrder } from "../../generated/prisma/client.js";
import { lockMembership, requireAdmin, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import {
  atomicInRange,
  decimalRate,
  formatBrl,
  formatUsdc,
  parseBrl,
  quoteUsdc,
} from "../../utils/money.js";
import { databaseTime } from "../../utils/database-clock.js";
import { jsonObject } from "../../utils/json.js";
import { requireSandboxMode } from "./mode.js";
import { idempotent, payloadHash } from "../../utils/idempotency.js";
import {
  quoteResponseSchema,
  orderResponseSchema,
  type QuoteCreate,
  type OrderCreate,
} from "./schemas.js";

export function orderDto(order: TopUpOrder, quote: TopUpQuote) {
  return orderResponseSchema.parse({
    id: order.id,
    treasuryId: order.treasuryId,
    mode: "SANDBOX",
    quote: quoteDto(quote),
    providerReference: order.providerReference,
    pixPayload: order.pixPayload,
    status: order.status,
    paymentExpiresAt: order.paymentExpiresAt.toISOString(),
    paidAt: order.paidAt?.toISOString() ?? null,
    settledAt: order.settledAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
  });
}

export function quoteDto(quote: TopUpQuote) {
  return quoteResponseSchema.parse({
    id: quote.id,
    treasuryId: quote.treasuryId,
    mode: quote.mode,
    fiatCurrency: "BRL",
    fiatAmount: formatBrl(quote.fiatAmountCents),
    networkFee: formatBrl(quote.networkFeeCents),
    serviceFee: formatBrl(quote.serviceFeeCents),
    exchangeRate: quote.exchangeRate.toString(),
    usdcAmount: formatUsdc(quote.usdcAmountAtomic),
    expiresAt: quote.expiresAt.toISOString(),
    createdAt: quote.createdAt.toISOString(),
  });
}
export function topupService(prisma: PrismaClient, env: Environment) {
  return {
    async createOrder(scope: CompanyScope, input: OrderCreate, key: string) {
      requireSandboxMode(env);
      requireAdmin(scope);
      return idempotent(prisma, scope, "TOPUP_ORDER_CREATE", key, input, async (tx) => {
        const quote = await tx.topUpQuote.findFirst({
          where: { companyId: scope.companyId, id: input.quoteId },
        });
        if (!quote) throw new ApiError(404, "NOT_FOUND", "Quote not found");
        await lockMembership(tx, scope, true);
        await tx.$queryRaw`SELECT id FROM trevio.treasuries WHERE company_id=${scope.companyId}::uuid AND id=${quote.treasuryId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM trevio.topup_quotes WHERE company_id=${scope.companyId}::uuid AND id=${quote.id}::uuid FOR UPDATE`;
        const existing = await tx.topUpOrder.findUnique({ where: { quoteId: quote.id } });
        if (existing) {
          if (existing.idempotencyKey !== key || existing.requestHash !== payloadHash(input))
            throw new ApiError(409, "QUOTE_ALREADY_ORDERED", "Quote already has an order");
          return {
            resourceId: existing.id,
            responseStatus: 201,
            response: jsonObject(orderDto(existing, quote)),
          };
        }
        const treasury = await tx.treasury.findFirstOrThrow({
          where: { companyId: scope.companyId, id: quote.treasuryId },
        });
        if (treasury.status !== "ACTIVE")
          throw new ApiError(409, "TREASURY_NOT_OPERATIONAL", "Treasury is not operational");
        const now = await databaseTime(tx);
        if (quote.expiresAt <= now) throw new ApiError(409, "QUOTE_EXPIRED", "Quote has expired");
        const providerReference = `SANDBOX-${randomUUID()}`;
        const order = await tx.topUpOrder.create({
          data: {
            companyId: scope.companyId,
            treasuryId: quote.treasuryId,
            quoteId: quote.id,
            providerReference,
            pixPayload: `SANDBOX_ONLY|NOT_A_REAL_PIX|${providerReference}|BRL:${formatBrl(quote.fiatAmountCents)}`,
            paymentExpiresAt: new Date(now.getTime() + env.TOPUP_ORDER_TTL_SECONDS * 1000),
            idempotencyKey: key,
            requestHash: payloadHash(input),
          },
        });
        const response = jsonObject(orderDto(order, quote));
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action: "TOPUP_ORDER_CREATED",
            entityType: "TopUpOrder",
            entityId: order.id,
            after: response,
          },
        });
        return { resourceId: order.id, responseStatus: 201, response };
      });
    },
    async createQuote(scope: CompanyScope, input: QuoteCreate) {
      requireSandboxMode(env);
      requireAdmin(scope);
      let networkFeeCents: bigint, serviceFeeCents: bigint;
      try {
        networkFeeCents = atomicInRange(BigInt(env.SANDBOX_NETWORK_FEE_CENTS));
        serviceFeeCents = atomicInRange(BigInt(env.SANDBOX_SERVICE_FEE_CENTS));
        decimalRate(env.SANDBOX_BRL_PER_USDC);
      } catch {
        throw new ApiError(
          503,
          "QUOTE_CONFIGURATION_UNAVAILABLE",
          "Sandbox quote parameters are unavailable",
        );
      }
      const fiatAmountCents = parseBrl(input.fiatAmount);
      let usdcAmountAtomic: bigint;
      try {
        usdcAmountAtomic = quoteUsdc(
          fiatAmountCents,
          networkFeeCents,
          serviceFeeCents,
          env.SANDBOX_BRL_PER_USDC,
        );
      } catch {
        throw new ApiError(
          422,
          "INVALID_QUOTE_AMOUNT",
          "Amount must cover fees and produce a supported positive USDC amount",
        );
      }
      return prisma.$transaction(async (tx) => {
        await lockMembership(tx, scope, true);
        await tx.$queryRaw`SELECT id FROM trevio.treasuries WHERE company_id=${scope.companyId}::uuid AND id=${input.treasuryId}::uuid FOR SHARE`;
        const treasury = await tx.treasury.findFirst({
          where: { companyId: scope.companyId, id: input.treasuryId },
        });
        if (!treasury) throw new ApiError(404, "NOT_FOUND", "Treasury not found");
        if (
          treasury.status !== "ACTIVE" ||
          treasury.network !== env.SOLANA_NETWORK ||
          treasury.tokenMint !== env.USDC_MINT
        )
          throw new ApiError(409, "TREASURY_NOT_OPERATIONAL", "Treasury is not operational");
        const now = await databaseTime(tx);
        const quote = await tx.topUpQuote.create({
          data: {
            companyId: scope.companyId,
            treasuryId: treasury.id,
            fiatAmountCents,
            networkFeeCents,
            serviceFeeCents,
            exchangeRate: env.SANDBOX_BRL_PER_USDC,
            usdcAmountAtomic,
            mode: "SANDBOX",
            expiresAt: new Date(now.getTime() + env.TOPUP_QUOTE_TTL_SECONDS * 1000),
          },
        });
        const response = quoteDto(quote);
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action: "TOPUP_QUOTE_CREATED",
            entityType: "TopUpQuote",
            entityId: quote.id,
            after: jsonObject(response),
          },
        });
        return response;
      });
    },
  };
}
