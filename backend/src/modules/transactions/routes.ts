import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import { accessControl } from "../../plugins/auth.js";
import { resourceIdSchema } from "../../utils/resource-id.js";
import { ApiError } from "../../plugins/errors.js";
import { transactionCsv } from "./csv.js";
import { transactionExportSchema } from "./schemas.js";
import { transactionService } from "./service.js";
import {
  transactionQuerySchema,
  transactionIdSchema,
  transactionListResponseSchema,
  transactionDetailSchema,
} from "./schemas.js";

export function registerTransactions(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>(),
    access = accessControl(auth, prisma),
    service = transactionService(prisma);
  routes.get(
    "/transactions/export",
    { schema: { querystring: transactionExportSchema } },
    async (request, reply) => {
      const { maxRows, ...query } = request.query;
      const result = await service.list(await access.company(request), query, maxRows);
      if (result.nextCursor)
        throw new ApiError(
          413,
          "EXPORT_LIMIT_EXCEEDED",
          "Export exceeds maxRows; narrow the filters",
        );
      return reply
        .type("text/csv; charset=utf-8")
        .header("Content-Disposition", 'attachment; filename="trevio-transactions.csv"')
        .header("Cache-Control", "no-store")
        .send(transactionCsv(result.items));
    },
  );
  routes.get(
    "/transactions",
    {
      schema: {
        querystring: transactionQuerySchema,
        response: { 200: transactionListResponseSchema },
      },
    },
    async (request) => service.list(await access.company(request), request.query),
  );
  routes.get(
    "/transactions/:id",
    {
      schema: {
        params: z.strictObject({ id: transactionIdSchema }),
        response: { 200: transactionDetailSchema },
      },
    },
    async (request) => service.detail(await access.company(request), request.params.id),
  );
  routes.get(
    "/treasuries/:id/activity",
    {
      schema: {
        params: z.strictObject({ id: resourceIdSchema }),
        querystring: transactionQuerySchema,
        response: { 200: transactionListResponseSchema },
      },
    },
    async (request) => {
      const scope = await access.company(request);
      if (request.query.treasuryId && request.query.treasuryId !== request.params.id)
        throw new ApiError(400, "CONFLICTING_TREASURY_FILTER", "Treasury filter must match route");
      return service.list(scope, { ...request.query, treasuryId: request.params.id });
    },
  );
}
