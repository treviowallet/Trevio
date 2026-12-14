import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Pool } from "pg";
import { requireTestDatabase } from "../support/database.js";

test("admission migration preserves legacy company and membership while defaulting to pending", async () => {
  const originalUrl = requireTestDatabase();
  const databaseName = `admission_${randomUUID().replaceAll("-", "")}_test`;
  assert.match(databaseName, /^admission_[a-f0-9]{32}_test$/);
  const target = new URL(originalUrl);
  target.pathname = `/${databaseName}`;
  requireTestDatabase({ TEST_DATABASE_URL: target.toString() });
  const admin = new Pool({ connectionString: originalUrl, ssl: false });
  let isolated: Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    isolated = new Pool({ connectionString: target.toString(), ssl: false, max: 1 });
    for (const migration of [
      "20261007194000_initial",
      "20261007210000_blockchain_movement_identity",
    ])
      await isolated.query(
        await readFile(
          new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url),
          "utf8",
        ),
      );
    const companyId = randomUUID(),
      userId = randomUUID();
    await isolated.query(
      "INSERT INTO trevio.companies(id,legal_name,display_name,timezone) VALUES($1,'Legacy','Legacy','UTC')",
      [companyId],
    );
    await isolated.query(
      "INSERT INTO trevio.memberships(id,company_id,auth_user_id,role) VALUES($1,$2,$3,'ADMIN')",
      [randomUUID(), companyId, userId],
    );
    await isolated.query(
      await readFile(
        new URL(
          "../../prisma/migrations/20261101190000_company_admission/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const result = await isolated.query(
      "SELECT c.access_status,c.access_version,m.auth_user_id FROM trevio.companies c JOIN trevio.memberships m ON m.company_id=c.id WHERE c.id=$1",
      [companyId],
    );
    assert.deepEqual(result.rows, [
      { access_status: "PENDING", access_version: 1, auth_user_id: userId },
    ]);
  } finally {
    await isolated?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    await admin.end();
  }
});
