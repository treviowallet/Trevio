import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import { employeeService } from "./service.js";
import {
  employeeCreateSchema,
  employeeListSchema,
  employeeParamsSchema,
  employeePatchSchema,
  employeeResponseSchema,
  accountListSchema,
  accountPatchSchema,
  accountResponseSchema,
} from "./schemas.js";

export function registerEmployees(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  env: Environment,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = employeeService(prisma, env);
  routes.post(
    "/employees",
    { schema: { body: employeeCreateSchema, response: { 201: employeeResponseSchema } } },
    async (request, reply) =>
      reply.code(201).send(await service.create(await access.admin(request), request.body)),
  );
  routes.get(
    "/employees",
    {
      schema: {
        querystring: employeeListSchema,
        response: {
          200: z.strictObject({
            items: z.array(employeeResponseSchema),
            nextCursor: z.uuid().nullable(),
          }),
        },
      },
    },
    async (request) => service.list(await access.admin(request), request.query),
  );
  routes.get(
    "/employees/:id",
    { schema: { params: employeeParamsSchema, response: { 200: employeeResponseSchema } } },
    async (request) => service.get(await access.admin(request), request.params.id),
  );
  routes.patch(
    "/employees/:id",
    {
      schema: {
        params: employeeParamsSchema,
        body: employeePatchSchema,
        response: { 200: employeeResponseSchema },
      },
    },
    async (request) => service.patch(await access.admin(request), request.params.id, request.body),
  );
  routes.get(
    "/spending-accounts",
    {
      schema: {
        querystring: accountListSchema,
        response: {
          200: z.strictObject({
            items: z.array(accountResponseSchema),
            nextCursor: z.uuid().nullable(),
          }),
        },
      },
    },
    async (request) => service.listAccounts(await access.company(request), request.query),
  );
  routes.patch(
    "/spending-accounts/:id",
    {
      schema: {
        params: employeeParamsSchema,
        body: accountPatchSchema,
        response: { 200: accountResponseSchema },
      },
    },
    async (request) =>
      service.patchAccount(await access.admin(request), request.params.id, request.body),
  );
}
