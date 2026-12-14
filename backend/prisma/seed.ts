import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import type { PrismaClient } from "../src/generated/prisma/client.js";
import { createDatabase } from "../src/plugins/database.js";
import { requireTestDatabase } from "../tests/support/database.js";
import { testEnvironment } from "../tests/support/environment.js";

export const seedCompanies = [
  {
    id: "a0000000-0000-4000-8000-000000000001",
    legalName: "Seed company A",
    displayName: "Seed A",
    timezone: "America/Sao_Paulo",
  },
  {
    id: "b0000000-0000-4000-8000-000000000001",
    legalName: "Seed company B",
    displayName: "Seed B",
    timezone: "America/Sao_Paulo",
  },
] as const;

export async function seedTestReferenceData(
  prisma: PrismaClient,
  input: NodeJS.ProcessEnv = process.env,
) {
  requireTestDatabase(input);
  return prisma.$transaction(async (tx) => {
    for (const company of seedCompanies) {
      await tx.company.upsert({ where: { id: company.id }, create: company, update: {} });
      await tx.category.upsert({
        where: { companyId_normalizedName: { companyId: company.id, normalizedName: "travel" } },
        create: { companyId: company.id, name: "Travel", normalizedName: "travel" },
        update: {},
      });
      await tx.employee.upsert({
        where: { companyId_email: { companyId: company.id, email: "employee@example.test" } },
        create: {
          companyId: company.id,
          name: "Test invited employee",
          email: "employee@example.test",
        },
        update: {},
      });
    }
    return seedCompanies.map(({ id }) => id);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Explicit, test-only seed. No dotenv, migrations, Auth users, signers or balances.
  const url = requireTestDatabase();
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: url });
  try {
    await seedTestReferenceData(database.prisma);
    process.stdout.write("Seeded two test companies; no Auth users or funds created.\n");
  } finally {
    await database.close();
  }
}
