import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import { budgetService } from "./service.js";
import {
  budgetCreateSchema,
  budgetListSchema,
  budgetParamsSchema,
  budgetPatchSchema,
  budgetResponseSchema,
} from "./schemas.js";

export function registerCategoryBudgets(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  env: Environment,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = budgetService(prisma, env);
  routes.post(
    "/category-budgets",
    { schema: { body: budgetCreateSchema, response: { 201: budgetResponseSchema } } },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          budgetResponseSchema.parse(
            await service.create(await access.admin(request), request.body),
          ),
        ),
  );
  routes.get(
    "/category-budgets",
    {
      schema: {
        querystring: budgetListSchema,
        response: {
          200: z.strictObject({
            items: z.array(budgetResponseSchema),
            nextCursor: z.uuid().nullable(),
          }),
        },
      },
    },
    async (request) => {
      const result = await service.list(await access.admin(request), request.query);
      return { ...result, items: result.items.map((item) => budgetResponseSchema.parse(item)) };
    },
  );
  routes.get(
    "/category-budgets/:id",
    { schema: { params: budgetParamsSchema, response: { 200: budgetResponseSchema } } },
    async (request) =>
      budgetResponseSchema.parse(await service.get(await access.admin(request), request.params.id)),
  );
  routes.patch(
    "/category-budgets/:id",
    {
      schema: {
        params: budgetParamsSchema,
        body: budgetPatchSchema,
        response: { 200: budgetResponseSchema },
      },
    },
    async (request) =>
      budgetResponseSchema.parse(
        await service.patch(await access.admin(request), request.params.id, request.body),
      ),
  );
}
