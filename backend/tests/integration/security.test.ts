import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, after, test } from "node:test";
import { createDatabase } from "../../src/plugins/database.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";

const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
const securitySql = await readFile(new URL("../../sql/security.sql", import.meta.url), "utf8");
before(async () => {
  await database.pool.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    END $$;
    GRANT USAGE ON SCHEMA trevio TO anon, authenticated;
    GRANT SELECT ON ALL TABLES IN SCHEMA trevio TO anon, authenticated;`);
  await database.pool.query(securitySql);
  await database.pool.query(securitySql); // Provisioning is repeatable.
});
after(() => database.close());

async function asRole(
  role: "anon" | "authenticated" | "trevio_runtime",
  run: (query: (sql: string) => Promise<unknown>) => Promise<void>,
) {
  const client = await database.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL ROLE ${role}`);
    await run((sql) => client.query(sql));
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

test("anon/authenticated cannot access any business table even if the schema were exposed", async () => {
  const tables = await database.pool.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname='trevio' AND tablename <> '_prisma_migrations'",
  );
  for (const role of ["anon", "authenticated"] as const) {
    for (const { tablename } of tables.rows) {
      await asRole(role, async (query) => {
        await assert.rejects(query(`SELECT * FROM trevio.${tablename} LIMIT 1`), { code: "42501" });
      });
    }
  }
});

test("runtime reads and writes through RLS but cannot delete history, modify grants or the ledger", async () => {
  await asRole("trevio_runtime", async (query) => {
    await query("SELECT id FROM trevio.companies LIMIT 1");
    await query(
      "INSERT INTO trevio.companies(legal_name,display_name,timezone) VALUES('Role test','Role test','UTC')",
    );
    await query("UPDATE trevio.companies SET display_name=display_name WHERE false");
  });
  for (const sql of [
    "DELETE FROM trevio.expenses WHERE false",
    "UPDATE trevio.audit_events SET id=id WHERE false",
    "SELECT * FROM trevio._prisma_migrations",
    "CREATE TABLE trevio.runtime_ddl_probe(id uuid)",
    "ALTER TABLE trevio.expenses DISABLE ROW LEVEL SECURITY",
  ]) {
    await asRole("trevio_runtime", async (query) => {
      await assert.rejects(query(sql), { code: "42501" });
    });
  }
  const policies = await database.pool.query(
    "SELECT roles::text[] AS roles FROM pg_policies WHERE schemaname='trevio'",
  );
  assert.ok(policies.rows.length >= 25);
  for (const policy of policies.rows) assert.deepEqual(policy.roles, ["trevio_runtime"]);
});

test("default table privileges never grant Data API roles access to future tables", async () => {
  const client = await database.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("CREATE TABLE trevio.default_privilege_probe(id uuid)");
    const result = await client.query(
      "SELECT has_table_privilege('anon','trevio.default_privilege_probe','SELECT') AS anon, has_table_privilege('authenticated','trevio.default_privilege_probe','INSERT') AS authenticated, has_table_privilege('trevio_runtime','trevio.default_privilege_probe','SELECT') AS runtime",
    );
    assert.deepEqual(result.rows[0], { anon: false, authenticated: false, runtime: true });
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});
