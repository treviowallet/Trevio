import assert from "node:assert/strict";
import { test } from "node:test";
import { seedCompanies, seedTestReferenceData } from "../../prisma/seed.js";
import { createDatabase } from "../../src/plugins/database.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";

test("explicit test seed is repeatable and creates no Auth identity, membership, wallet or funds", async () => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  try {
    await seedTestReferenceData(database.prisma);
    await seedTestReferenceData(database.prisma);
    const scope = { companyId: { in: seedCompanies.map((company) => company.id) } };
    assert.equal(await database.prisma.company.count({ where: { id: scope.companyId } }), 2);
    assert.equal(await database.prisma.employee.count({ where: scope }), 2);
    assert.equal(
      await database.prisma.employee.count({ where: { ...scope, authUserId: { not: null } } }),
      0,
    );
    assert.equal(await database.prisma.membership.count({ where: scope }), 0);
    assert.equal(await database.prisma.treasury.count({ where: scope }), 0);
    assert.equal(await database.prisma.blockchainTransaction.count({ where: scope }), 0);
    await assert.rejects(
      seedTestReferenceData(database.prisma, {
        TEST_DATABASE_URL: "postgresql://prod.example.com/real",
      }),
      /loopback/,
    );
  } finally {
    await database.close();
  }
});
