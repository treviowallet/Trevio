import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { Environment } from "../../config/env.js";
import { accessControl } from "../../plugins/auth.js";
import { expenseService } from "./service.js";
import {
  expenseCreateSchema,
  expenseListSchema,
  expenseParamsSchema,
  expenseResponseSchema,
  expenseOptionsQuerySchema,
  expenseOptionsResponseSchema,
} from "./schemas.js";

export function registerExpenses(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  env: Environment,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = expenseService(prisma, env);
  routes.get(
    "/expenses/options",
    {
      schema: {
        querystring: expenseOptionsQuerySchema,
        response: { 200: expenseOptionsResponseSchema },
      },
    },
    async (request) =>
      expenseOptionsResponseSchema.parse(
        await service.options(await access.company(request), request.query),
      ),
  );
  routes.post(
    "/expenses",
    {
      schema: {
        body: expenseCreateSchema,
        response: { 202: expenseResponseSchema, 422: expenseResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await service.create(
        await access.company(request),
        typeof request.headers["idempotency-key"] === "string"
          ? request.headers["idempotency-key"]
          : "",
        request.body,
      );
      return reply
        .code(result.responseStatus as 202 | 422)
        .send(expenseResponseSchema.parse(result.response));
    },
  );
  routes.get(
    "/expenses/:id",
    { schema: { params: expenseParamsSchema, response: { 200: expenseResponseSchema } } },
    async (request) => service.get(await access.company(request), request.params.id),
  );
  routes.get(
    "/expenses",
    {
      schema: {
        querystring: expenseListSchema,
        response: {
          200: z.strictObject({
            items: z.array(expenseResponseSchema),
            nextCursor: z.uuid().nullable(),
          }),
        },
      },
    },
    async (request) => service.list(await access.company(request), request.query),
  );
}
