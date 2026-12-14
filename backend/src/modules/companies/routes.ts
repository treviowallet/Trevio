import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "../../plugins/errors.js";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { accessControl } from "../../plugins/auth.js";
import { companyCreateSchema, companyPatchSchema, companyResponseSchema } from "./schemas.js";
import { companyService } from "./service.js";
import { registerRegistrationRoutes } from "./registration-routes.js";

export function registerCompanies(app: FastifyInstance, prisma: PrismaClient, auth: AuthGateway) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  const service = companyService(prisma);
  registerRegistrationRoutes(app, prisma, auth);
  routes.post(
    "/companies",
    { schema: { body: companyCreateSchema, response: { 201: companyResponseSchema } } },
    async (request, reply) => {
      const identity = await access.identity(request);
      const user = await auth.currentUser(identity.token);
      if (user.userId !== identity.userId)
        throw new ApiError(401, "INVALID_ACCESS_TOKEN", "Identity changed");
      return reply.code(201).send(await service.create(user, request.body));
    },
  );
  routes.get(
    "/onboarding/companies",
    {
      schema: {
        response: {
          200: z.object({
            items: z.array(
              companyResponseSchema.extend({
                role: z.enum(["ADMIN", "EMPLOYEE"]),
                registrationComplete: z.boolean(),
              }),
            ),
          }),
        },
      },
    },
    async (request) => {
      const identity = await access.identity(request);
      return service.onboarding(identity.userId);
    },
  );
  routes.get(
    "/company",
    { schema: { response: { 200: companyResponseSchema } } },
    async (request) => service.get(await access.company(request)),
  );
  routes.patch(
    "/company",
    { schema: { body: companyPatchSchema, response: { 200: companyResponseSchema } } },
    async (request) => service.patch(await access.admin(request), request.body),
  );
}
