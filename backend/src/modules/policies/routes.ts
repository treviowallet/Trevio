import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import { policyService } from "./service.js";
import {
  policyCreateSchema,
  policyListSchema,
  policyParamsSchema,
  policyPatchSchema,
  policyResponseSchema,
} from "./schemas.js";

export function registerPolicies(app: FastifyInstance, prisma: PrismaClient, auth: AuthGateway) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = policyService(prisma);
  routes.post(
    "/policies",
    { schema: { body: policyCreateSchema, response: { 201: policyResponseSchema } } },
    async (request, reply) =>
      reply.code(201).send(await service.create(await access.admin(request), request.body)),
  );
  routes.get(
    "/policies",
    {
      schema: {
        querystring: policyListSchema,
        response: {
          200: z.strictObject({
            items: z.array(policyResponseSchema),
            nextCursor: z.uuid().nullable(),
          }),
        },
      },
    },
    async (request) => service.list(await access.admin(request), request.query),
  );
  routes.get(
    "/policies/:id",
    { schema: { params: policyParamsSchema, response: { 200: policyResponseSchema } } },
    async (request) => service.get(await access.admin(request), request.params.id),
  );
  routes.patch(
    "/policies/:id",
    {
      schema: {
        params: policyParamsSchema,
        body: policyPatchSchema,
        response: { 200: policyResponseSchema },
      },
    },
    async (request) => service.patch(await access.admin(request), request.params.id, request.body),
  );
}
