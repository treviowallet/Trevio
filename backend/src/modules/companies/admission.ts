import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../plugins/errors.js";
import { enqueueCompanyNotification } from "./notifications.js";
import type { Transaction } from "../../plugins/database.js";

export const admissionSchema = z.strictObject({
  companyId: z.uuid(),
  action: z.enum(["approve", "reject", "suspend", "reactivate"]),
  operator: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(1).max(500),
  contactEmail: z.email().optional(),
});

// Only the private CLI invokes this service; deliberately not registered as an HTTP route.
export async function decideCompanyAdmission(
  prisma: PrismaClient,
  input: z.input<typeof admissionSchema>,
) {
  return prisma.$transaction((tx) => decideCompanyAdmissionInTransaction(tx, input));
}

export async function decideCompanyAdmissionInTransaction(
  tx: Transaction,
  input: z.input<typeof admissionSchema>,
) {
  const data = admissionSchema.parse(input);
  const transitions = {
    approve: { from: "PENDING", to: "APPROVED", event: "APPROVED" },
    reject: { from: "PENDING", to: "REJECTED", event: "REJECTED" },
    suspend: { from: "APPROVED", to: "SUSPENDED", event: "SUSPENDED" },
    reactivate: { from: "SUSPENDED", to: "APPROVED", event: "REACTIVATED" },
  } as const;
  const transition = transitions[data.action];
  await tx.$queryRaw`SELECT id FROM trevio.companies WHERE id=${data.companyId}::uuid FOR UPDATE`;
  const before = await tx.company.findUnique({ where: { id: data.companyId } });
  if (!before) throw new ApiError(404, "NOT_FOUND", "Company not found");
  if (before.accessStatus === transition.to)
    return {
      changed: false,
      id: before.id,
      accessStatus: before.accessStatus,
      accessVersion: before.accessVersion,
    };
  if (before.accessStatus !== transition.from)
    throw new ApiError(409, "INVALID_ADMISSION_TRANSITION", "Invalid company access transition");
  if (!before.contactEmail && !data.contactEmail)
    throw new ApiError(
      409,
      "COMPANY_CONTACT_REQUIRED",
      "Legacy company requires an operator-verified contact email",
    );
  const company = await tx.company.update({
    where: { id: before.id },
    data: {
      accessStatus: transition.to,
      accessVersion: { increment: 1 },
      ...(data.contactEmail ? { contactEmail: data.contactEmail.toLowerCase() } : {}),
    },
  });
  await tx.auditEvent.create({
    data: {
      companyId: company.id,
      action: "COMPANY_ADMISSION_DECIDED",
      entityType: "Company",
      entityId: company.id,
      before: { accessStatus: before.accessStatus, accessVersion: before.accessVersion },
      after: {
        accessStatus: company.accessStatus,
        accessVersion: company.accessVersion,
        operator: data.operator,
        reason: data.reason,
        decision: data.action,
      },
    },
  });
  await enqueueCompanyNotification(tx, company, transition.event);
  return {
    changed: true,
    id: company.id,
    accessStatus: company.accessStatus,
    accessVersion: company.accessVersion,
  };
}
