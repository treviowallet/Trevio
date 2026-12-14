import type { PrismaClient } from "../../generated/prisma/client.js";
import type { CompanyScope } from "../../plugins/auth.js";

export function companyRepository(prisma: PrismaClient) {
  return {
    find: (scope: CompanyScope) => prisma.company.findUnique({ where: { id: scope.companyId } }),
  };
}
