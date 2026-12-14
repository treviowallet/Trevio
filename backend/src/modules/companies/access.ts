import type { PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { ApiError } from "../../plugins/errors.js";

export function requireApprovedCompany(company: { accessStatus: string }) {
  if (company.accessStatus !== "APPROVED")
    throw new ApiError(403, "COMPANY_NOT_APPROVED", "Company is not approved for operations");
}

// Company is always the first lock. Reconciliation may lock it without requiring approval.
export async function lockCompanyAccess(tx: Transaction, companyId: string) {
  const rows = await tx.$queryRaw<{ accessStatus: string; accessVersion: number }[]>`
    SELECT access_status AS "accessStatus", access_version AS "accessVersion"
    FROM trevio.companies WHERE id=${companyId}::uuid FOR SHARE`;
  if (!rows.length) throw new ApiError(404, "NOT_FOUND", "Company not found");
  requireApprovedCompany(rows[0]);
  return rows[0];
}

export async function checkCompanyAccess(prisma: PrismaClient, companyId: string) {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) throw new ApiError(404, "NOT_FOUND", "Company not found");
  requireApprovedCompany(company);
  return company;
}
