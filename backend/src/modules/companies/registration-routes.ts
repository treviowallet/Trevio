import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { Transaction } from "../../plugins/database.js";
import { accessControl } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { companyCreateSchema, companyResponseSchema } from "./schemas.js";
import { companyDto } from "./service.js";
import {
  registrationDetailsSchema,
  userProfileSchema,
  userProfileResponseSchema,
  registrationDetailsResponseSchema,
} from "./registration-schemas.js";

// Registration can be corrected while PENDING. This grants no operational access.
async function registrationAdmin(tx: Transaction, companyId: string, userId: string) {
  await tx.$queryRaw`SELECT id FROM trevio.companies WHERE id=${companyId}::uuid FOR UPDATE`;
  const membership = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM trevio.memberships
    WHERE company_id=${companyId}::uuid AND auth_user_id=${userId}::uuid AND role='ADMIN' AND status='ACTIVE' FOR SHARE`;
  if (!membership.length)
    throw new ApiError(403, "ADMIN_REQUIRED", "An active administrator membership is required");
}
function detailsDto(row: Record<string, unknown> | null) {
  if (!row) return null;
  return registrationDetailsSchema.parse(
    Object.fromEntries(
      Object.entries(row).filter(([key]) => !["companyId", "createdAt", "updatedAt"].includes(key)),
    ),
  );
}
export function registerRegistrationRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
) {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = accessControl(auth, prisma);
  routes.get(
    "/me/profile",
    { schema: { response: { 200: z.object({ profile: userProfileResponseSchema.nullable() }) } } },
    async (request) => {
      const identity = await access.identity(request);
      const row = await prisma.userProfile.findUnique({
        where: { authUserId: identity.userId },
        select: { fullName: true, jobTitle: true, phone: true },
      });
      return { profile: row };
    },
  );
  routes.patch(
    "/me/profile",
    {
      schema: {
        body: userProfileSchema,
        response: { 200: z.object({ profile: userProfileResponseSchema }) },
      },
    },
    async (request) => {
      const identity = await access.identity(request);
      const current = await auth.currentUser(identity.token);
      if (current.userId !== identity.userId || !current.emailVerified)
        throw new ApiError(403, "VERIFIED_EMAIL_REQUIRED", "A verified current email is required");
      return {
        profile: await prisma.userProfile.upsert({
          where: { authUserId: identity.userId },
          create: { authUserId: identity.userId, ...request.body },
          update: request.body,
          select: { fullName: true, jobTitle: true, phone: true },
        }),
      };
    },
  );
  const params = z.object({ companyId: z.uuid() });
  const response = z.object({
    company: companyResponseSchema,
    registrationDetails: registrationDetailsResponseSchema.nullable(),
    revision: z.iso.datetime(),
  });
  routes.get(
    "/onboarding/companies/:companyId/registration",
    { schema: { params, response: { 200: response } } },
    async (request) => {
      const identity = await access.identity(request);
      return prisma.$transaction(async (tx) => {
        await registrationAdmin(tx, request.params.companyId, identity.userId);
        const company = await tx.company.findUniqueOrThrow({
          where: { id: request.params.companyId },
          include: { registrationProfile: true },
        });
        return {
          company: companyDto(company),
          registrationDetails: detailsDto(company.registrationProfile),
          revision: company.updatedAt.toISOString(),
        };
      });
    },
  );
  routes.patch(
    "/onboarding/companies/:companyId/registration",
    {
      schema: {
        params,
        body: companyCreateSchema.omit({ registrationDetails: true }).extend({
          registrationDetails: registrationDetailsSchema,
          expectedRevision: z.iso.datetime(),
        }),
        response: { 200: response },
      },
    },
    async (request) => {
      const identity = await access.identity(request);
      const current = await auth.currentUser(identity.token);
      if (current.userId !== identity.userId || !current.emailVerified)
        throw new ApiError(403, "VERIFIED_EMAIL_REQUIRED", "A verified current email is required");
      return prisma.$transaction(async (tx) => {
        const companyId = request.params.companyId;
        await registrationAdmin(tx, companyId, identity.userId);
        const before = await tx.company.findUniqueOrThrow({ where: { id: companyId } });
        if (before.updatedAt.toISOString() !== request.body.expectedRevision)
          throw new ApiError(
            409,
            "COMPANY_PROFILE_CHANGED",
            "Company details changed. Reload before saving.",
          );
        const { registrationDetails } = request.body;
        const companyFields = {
          legalName: request.body.legalName,
          displayName: request.body.displayName,
          timezone: request.body.timezone,
        };
        if (
          companyFields.timezone !== before.timezone &&
          (await tx.expense.count({
            where: { companyId, status: { notIn: ["REQUESTED", "DECLINED"] } },
          }))
        )
          throw new ApiError(
            409,
            "TIMEZONE_MIGRATION_REQUIRED",
            "Timezone change requires an explicit historical consumption migration",
          );
        const company = await tx.company.update({ where: { id: companyId }, data: companyFields });
        const details = await tx.companyRegistration.upsert({
          where: { companyId },
          create: { companyId, ...registrationDetails },
          update: registrationDetails,
        });
        await tx.auditEvent.create({
          data: {
            companyId,
            actorUserId: identity.userId,
            action: "COMPANY_REGISTRATION_UPDATED",
            entityType: "Company",
            entityId: companyId,
            after: { fields: Object.keys(registrationDetails), profileComplete: true },
          },
        });
        return {
          company: companyDto(company),
          registrationDetails: detailsDto(details),
          revision: company.updatedAt.toISOString(),
        };
      });
    },
  );
}
