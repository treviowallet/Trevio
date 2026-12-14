import type { Company, PrismaClient } from "../../generated/prisma/client.js";
import type { CompanyScope } from "../../plugins/auth.js";
import { lockMembership } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { jsonObject } from "../../utils/json.js";
import { companyRepository } from "./repository.js";
import type { CompanyCreate, CompanyPatch } from "./schemas.js";
import type { CurrentUser } from "../../gateways/supabase-auth.js";
import { enqueueCompanyNotification } from "./notifications.js";
import { activePreapproval, preapprovalEmail } from "./preapprovals.js";
import { databaseTime } from "../../utils/database-clock.js";

export function companyDto(company: Company) {
  return {
    id: company.id,
    legalName: company.legalName,
    displayName: company.displayName,
    timezone: company.timezone,
    accessStatus: company.accessStatus,
    accessVersion: company.accessVersion,
    createdAt: company.createdAt.toISOString(),
    updatedAt: company.updatedAt.toISOString(),
  };
}

export function companyService(prisma: PrismaClient) {
  const repository = companyRepository(prisma);
  return {
    async onboarding(userId: string) {
      const memberships = await prisma.membership.findMany({
        where: { authUserId: userId, status: "ACTIVE" },
        include: { company: { include: { registrationProfile: { select: { companyId: true } } } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return {
        items: memberships.map((membership) => ({
          ...companyDto(membership.company),
          role: membership.role,
          registrationComplete: Boolean(membership.company.registrationProfile),
        })),
      };
    },
    async create(user: CurrentUser, data: CompanyCreate) {
      if (!user.emailVerified)
        throw new ApiError(403, "VERIFIED_EMAIL_REQUIRED", "Verified current email is required");
      const email = preapprovalEmail.parse(user.email);
      return prisma.$transaction(async (tx) => {
        const preapproval = await activePreapproval(tx, email);
        const existing = await tx.company.findUnique({ where: { contactEmail: email } });
        if (existing) {
          const member = await tx.membership.findFirst({
            where: {
              companyId: existing.id,
              authUserId: user.userId,
              role: "ADMIN",
              status: "ACTIVE",
            },
          });
          if (!member)
            throw new ApiError(
              409,
              "COMPANY_EMAIL_ALREADY_REGISTERED",
              "This email is already associated with a company. Contact support to recover the original account.",
            );
          return companyDto(existing);
        }
        const { registrationDetails, ...companyData } = data;
        const company = await tx.company.create({
          data: {
            ...companyData,
            contactEmail: email,
            accessStatus: preapproval ? "APPROVED" : "PENDING",
          },
        });
        if (registrationDetails)
          await tx.companyRegistration.create({
            data: { ...registrationDetails, companyId: company.id },
          });
        await tx.membership.create({
          data: { companyId: company.id, authUserId: user.userId, role: "ADMIN" },
        });
        await tx.auditEvent.create({
          data: {
            companyId: company.id,
            actorUserId: user.userId,
            action: "COMPANY_CREATED",
            entityType: "Company",
            entityId: company.id,
            after: jsonObject(companyDto(company)),
          },
        });
        if (preapproval) {
          await tx.companyPreapproval.update({
            where: { id: preapproval.id },
            data: { consumedAt: await databaseTime(tx), companyId: company.id },
          });
          await tx.auditEvent.create({
            data: {
              companyId: company.id,
              actorUserId: user.userId,
              action: "COMPANY_ADMISSION_DECIDED",
              entityType: "Company",
              entityId: company.id,
              before: { registered: false },
              after: {
                accessStatus: "APPROVED",
                accessVersion: company.accessVersion,
                decision: "preapprove",
                operator: preapproval.operator,
                reason: preapproval.reason,
                preapprovalId: preapproval.id,
              },
            },
          });
        }
        await enqueueCompanyNotification(tx, company, preapproval ? "APPROVED" : "RECEIVED");
        return companyDto(company);
      });
    },
    async get(scope: CompanyScope) {
      const company = await repository.find(scope);
      if (!company) throw new ApiError(404, "NOT_FOUND", "Resource not found");
      return companyDto(company);
    },
    async patch(scope: CompanyScope, data: CompanyPatch) {
      return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM trevio.companies WHERE id=${scope.companyId}::uuid FOR UPDATE`;
        await lockMembership(tx, scope, true);
        const before = await tx.company.findUnique({ where: { id: scope.companyId } });
        if (!before) throw new ApiError(404, "NOT_FOUND", "Resource not found");
        if (data.timezone && data.timezone !== before.timezone) {
          const consumed = await tx.expense.count({
            where: { companyId: scope.companyId, status: { notIn: ["REQUESTED", "DECLINED"] } },
          });
          if (consumed)
            throw new ApiError(
              409,
              "TIMEZONE_MIGRATION_REQUIRED",
              "Timezone change requires an explicit historical consumption migration",
            );
        }
        const company = await tx.company.update({ where: { id: scope.companyId }, data });
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action: "COMPANY_UPDATED",
            entityType: "Company",
            entityId: company.id,
            before: jsonObject(companyDto(before)),
            after: jsonObject(companyDto(company)),
          },
        });
        return companyDto(company);
      });
    },
  };
}
