import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import { categoryService } from "./service.js";
import {
  categoryCreateSchema,
  categoryListSchema,
  categoryParamsSchema,
  categoryPatchSchema,
  categoryResponseSchema,
} from "./schemas.js";

export function registerCategories(app: FastifyInstance, prisma: PrismaClient, auth: AuthGateway) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = categoryService(prisma);
  routes.post(
    "/categories",
    { schema: { body: categoryCreateSchema, response: { 201: categoryResponseSchema } } },
    async (request, reply) =>
      reply.code(201).send(await service.create(await access.admin(request), request.body)),
  );
  routes.get(
    "/categories",
    {
      schema: {
        querystring: categoryListSchema,
        response: {
          200: z.strictObject({
            items: z.array(categoryResponseSchema),
            nextCursor: z.uuid().nullable(),
          }),
        },
      },
    },
    async (request) => service.list(await access.admin(request), request.query),
  );
  routes.get(
    "/categories/:id",
    { schema: { params: categoryParamsSchema, response: { 200: categoryResponseSchema } } },
    async (request) => service.get(await access.admin(request), request.params.id),
  );
  routes.patch(
    "/categories/:id",
    {
      schema: {
        params: categoryParamsSchema,
        body: categoryPatchSchema,
        response: { 200: categoryResponseSchema },
      },
    },
    async (request) => service.patch(await access.admin(request), request.params.id, request.body),
  );
}
