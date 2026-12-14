import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { employeeParamsSchema } from "../employees/schemas.js";
import { invitationAcceptSchema, invitationService } from "./service.js";

export function registerInvitations(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  env: Environment,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = invitationService(prisma, env);
  routes.post(
    "/employees/:id/invitations",
    {
      schema: {
        params: employeeParamsSchema,
        response: {
          201: z.strictObject({
            id: z.uuid(),
            employeeId: z.uuid(),
            email: z.email(),
            status: z.enum(["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"]),
            expiresAt: z.iso.datetime(),
            createdAt: z.iso.datetime(),
          }),
        },
      },
    },
    async (request, reply) =>
      reply.code(201).send(await service.create(await access.admin(request), request.params.id)),
  );
  routes.post(
    "/invitations/accept",
    {
      schema: {
        body: invitationAcceptSchema,
        response: {
          200: z.strictObject({
            companyId: z.uuid(),
            employeeId: z.uuid(),
            status: z.literal("ACCEPTED"),
          }),
        },
      },
    },
    async (request) => {
      const identity = await access.identity(request);
      // Current-user network lookup finishes before any database locks are acquired.
      const current = await auth.currentUser(identity.token);
      if (current.userId !== identity.userId)
        throw new ApiError(
          401,
          "INVALID_ACCESS_TOKEN",
          "Authenticated identity does not match current user",
        );
      return service.accept(current, request.body.token);
    },
  );
}
