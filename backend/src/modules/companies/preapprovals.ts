import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { databaseTime } from "../../utils/database-clock.js";
import { decideCompanyAdmissionInTransaction } from "./admission.js";
import { ApiError } from "../../plugins/errors.js";

export const preapprovalEmail = z.string().trim().toLowerCase().pipe(z.email().max(320));
const decision = z.strictObject({
  email: preapprovalEmail,
  operator: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(1).max(500),
});
export async function lockPreapprovalEmail(tx: Transaction, email: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 81027))`;
}
export async function activePreapproval(tx: Transaction, email: string) {
  // All writers take the same email lock, including company creation and revocation.
  await lockPreapprovalEmail(tx, email);
  return tx.companyPreapproval.findFirst({
    where: { email, consumedAt: null, revokedAt: null },
  });
}
// Private operator CLI only. Never exposed as an HTTP route.
export async function preapproveEmail(prisma: PrismaClient, input: z.input<typeof decision>) {
  const data = decision.parse(input);
  return prisma.$transaction(async (tx) => {
    const existing = await activePreapproval(tx, data.email);
    const company = await tx.company.findUnique({ where: { contactEmail: data.email } });
    if (!company) {
      const used = await tx.companyPreapproval.findFirst({
        where: { email: data.email, consumedAt: { not: null } },
      });
      if (used)
        throw new ApiError(
          409,
          "COMPANY_EMAIL_ALREADY_REGISTERED",
          "Email is already associated with a company",
        );
      if (existing) return { changed: false, preapproval: existing, company: null };
      return {
        changed: true,
        preapproval: await tx.companyPreapproval.create({ data }),
        company: null,
      };
    }
    const bound = await tx.companyPreapproval.findUnique({ where: { companyId: company.id } });
    const result = await decideCompanyAdmissionInTransaction(tx, {
      companyId: company.id,
      action: "approve",
      operator: data.operator,
      reason: data.reason,
    });
    // Older versions allowed an unused reservation after a separate company approval.
    // Consolidate that duplicate authorization, preserving both historical records.
    if (bound && existing && bound.id !== existing.id) {
      await tx.companyPreapproval.update({
        where: { id: existing.id },
        data: {
          revokedAt: await databaseTime(tx),
          revokedBy: data.operator,
          revocationReason: "Consolidated with the already approved company",
        },
      });
    }
    const authorization = bound ?? existing ?? (await tx.companyPreapproval.create({ data }));
    const consumed = authorization.consumedAt
      ? authorization
      : await tx.companyPreapproval.update({
          where: { id: authorization.id },
          data: { companyId: company.id, consumedAt: await databaseTime(tx) },
        });
    return {
      changed: result.changed || !bound || Boolean(bound && existing && bound.id !== existing.id),
      preapproval: consumed,
      company: result,
    };
  });
}
export async function revokePreapproval(prisma: PrismaClient, input: z.input<typeof decision>) {
  const data = decision.parse(input);
  return prisma.$transaction(async (tx) => {
    const existing = await activePreapproval(tx, data.email);
    if (!existing) return { changed: false, preapproval: null };
    const preapproval = await tx.companyPreapproval.update({
      where: { id: existing.id },
      data: {
        revokedAt: await databaseTime(tx),
        revokedBy: data.operator,
        revocationReason: data.reason,
      },
    });
    return { changed: true, preapproval };
  });
}
