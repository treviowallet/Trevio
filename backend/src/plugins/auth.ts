import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { AuthGateway, Identity } from "../gateways/supabase-auth.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import type { Transaction } from "./database.js";
import { ApiError } from "./errors.js";
import { checkCompanyAccess, lockCompanyAccess } from "../modules/companies/access.js";

export type CompanyScope = {
  companyId: string;
  membershipId: string;
  actorUserId: string;
  role: "ADMIN" | "EMPLOYEE";
};

export function accessControl(auth: AuthGateway, prisma: PrismaClient) {
  async function identity(request: FastifyRequest): Promise<Identity> {
    const match = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "");
    if (!match) throw new ApiError(401, "ACCESS_TOKEN_REQUIRED", "Provide a Bearer access token");
    const identity = await auth.authenticate(match[1]);
    const deletion = await prisma.accountDeletion.findUnique({
      where: { authUserId: identity.userId },
    });
    if (deletion?.completedAt)
      throw new ApiError(401, "INVALID_ACCESS_TOKEN", "This account no longer exists");
    if (deletion)
      throw new ApiError(
        403,
        "ACCOUNT_DELETED",
        "This account has been deleted or is awaiting deletion",
      );
    return identity;
  }
  async function company(request: FastifyRequest, user?: Identity): Promise<CompanyScope> {
    const current = user ?? (await identity(request));
    const selector = request.headers["x-company-id"];
    if (
      selector !== undefined &&
      (typeof selector !== "string" || !z.uuid().safeParse(selector).success)
    )
      throw new ApiError(400, "INVALID_COMPANY_SELECTOR", "X-Company-Id must be a UUID");
    const memberships = await prisma.membership.findMany({
      where: {
        authUserId: current.userId,
        status: "ACTIVE",
        ...(selector ? { companyId: selector as string } : {}),
      },
      take: 2,
    });
    if (memberships.length === 0)
      throw new ApiError(403, "MEMBERSHIP_REQUIRED", "Active company membership is required");
    if (memberships.length > 1)
      throw new ApiError(400, "COMPANY_SELECTION_REQUIRED", "Select a company using X-Company-Id");
    const m = memberships[0];
    await checkCompanyAccess(prisma, m.companyId);
    return {
      companyId: m.companyId,
      membershipId: m.id,
      actorUserId: current.userId,
      role: m.role,
    };
  }
  return {
    identity,
    company,
    async admin(request: FastifyRequest) {
      const scope = await company(request);
      requireAdmin(scope);
      return scope;
    },
  };
}

export function requireAdmin(scope: CompanyScope): void {
  if (scope.role !== "ADMIN")
    throw new ApiError(403, "ADMIN_REQUIRED", "Administrator permission is required");
}

// Keep status/role stable until a mutating transaction commits; no external Auth call.
export async function lockMembership(
  tx: Transaction,
  scope: CompanyScope,
  admin = false,
): Promise<void> {
  await lockCompanyAccess(tx, scope.companyId);
  const rows = await tx.$queryRaw<
    { role: string }[]
  >`SELECT role FROM trevio.memberships WHERE id=${scope.membershipId}::uuid AND company_id=${scope.companyId}::uuid AND auth_user_id=${scope.actorUserId}::uuid AND status='ACTIVE' FOR SHARE`;
  if (!rows.length)
    throw new ApiError(403, "MEMBERSHIP_REQUIRED", "Active company membership is required");
  if (rows[0].role !== scope.role || (admin && rows[0].role !== "ADMIN"))
    throw new ApiError(
      403,
      "MEMBERSHIP_CHANGED",
      "Company permission changed; retry with current access",
    );
}
