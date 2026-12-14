import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import { treasuryService } from "./service.js";
import {
  treasuryCreateSchema,
  treasuryListSchema,
  treasuryParamsSchema,
  treasuryPatchSchema,
  treasuryResponseSchema,
} from "./schemas.js";

export function registerTreasuries(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  env: Environment,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = treasuryService(prisma, env);
  routes.post(
    "/treasuries",
    { schema: { body: treasuryCreateSchema, response: { 201: treasuryResponseSchema } } },
    async (request, reply) => {
      const scope = await access.admin(request);
      const key = request.headers["idempotency-key"];
      const result = await service.create(scope, request.body, typeof key === "string" ? key : "");
      return reply.code(201).send(treasuryResponseSchema.parse(result.response));
    },
  );
  routes.get(
    "/treasuries",
    {
      schema: {
        querystring: treasuryListSchema,
        response: {
          200: z.strictObject({
            items: z.array(treasuryResponseSchema),
            nextCursor: z.uuid().nullable(),
          }),
        },
      },
    },
    async (request) => service.list(await access.admin(request), request.query),
  );
  routes.get(
    "/treasuries/:id",
    { schema: { params: treasuryParamsSchema, response: { 200: treasuryResponseSchema } } },
    async (request) => service.get(await access.admin(request), request.params.id),
  );
  routes.patch(
    "/treasuries/:id",
    {
      schema: {
        params: treasuryParamsSchema,
        body: treasuryPatchSchema,
        response: { 200: treasuryResponseSchema },
      },
    },
    async (request) => service.patch(await access.admin(request), request.params.id, request.body),
  );
}
