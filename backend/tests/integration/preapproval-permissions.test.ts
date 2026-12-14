import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { Pool } from "pg";
import { requireTestDatabase } from "../support/database.js";

test("reapplying deployment security preserves consume-only preapprovals and prevents runtime grants/revocation", async () => {
  const original = requireTestDatabase(),
    name = `preapproval_${randomUUID().replaceAll("-", "")}_test`;
  const target = new URL(original);
  target.pathname = `/${name}`;
  requireTestDatabase({ TEST_DATABASE_URL: target.toString() });
  const admin = new Pool({ connectionString: original, ssl: false });
  let isolated: Pool | undefined,
    createdRole = false;
  try {
    const role = await admin.query("SELECT 1 FROM pg_roles WHERE rolname='trevio_runtime'");
    if (!role.rowCount) {
      await admin.query(
        "CREATE ROLE trevio_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS",
      );
      createdRole = true;
    }
    await admin.query(`CREATE DATABASE "${name}"`);
    isolated = new Pool({ connectionString: target.toString(), ssl: false, max: 1 });
    const directory = new URL("../../prisma/migrations/", import.meta.url);
    for (const migration of (await readdir(directory, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name)))
      await isolated.query(
        await readFile(new URL(`${migration.name}/migration.sql`, directory), "utf8"),
      );
    const security = await readFile(new URL("../../sql/security.sql", import.meta.url), "utf8");
    await isolated.query(security);
    await isolated.query(security);
    await isolated.query("GRANT USAGE ON SCHEMA trevio TO trevio_runtime");
    const company = randomUUID(),
      preapproval = randomUUID();
    await isolated.query(
      "INSERT INTO trevio.companies(id,legal_name,display_name,timezone) VALUES($1,'Permission test','Permission test','UTC')",
      [company],
    );
    await isolated.query(
      "INSERT INTO trevio.company_preapprovals(id,email,operator,reason) VALUES($1,'permission@example.test','test','Test only')",
      [preapproval],
    );
    const connection = await isolated.connect();
    try {
      await connection.query("BEGIN");
      await connection.query("SET LOCAL ROLE trevio_runtime");
      assert.equal(
        (
          await connection.query("SELECT id FROM trevio.company_preapprovals WHERE id=$1", [
            preapproval,
          ])
        ).rowCount,
        1,
      );
      await connection.query("ROLLBACK");
      for (const sql of [
        "INSERT INTO trevio.company_preapprovals(email,operator,reason) VALUES('attacker@example.test','runtime','Unauthorized')",
        "UPDATE trevio.company_preapprovals SET email='attacker@example.test'",
        "UPDATE trevio.company_preapprovals SET revoked_at=now(),revoked_by='runtime',revocation_reason='Unauthorized'",
      ]) {
        await connection.query("BEGIN");
        await connection.query("SET LOCAL ROLE trevio_runtime");
        await assert.rejects(connection.query(sql), { code: "42501" });
        await connection.query("ROLLBACK");
      }
      await connection.query("BEGIN");
      await connection.query("SET LOCAL ROLE trevio_runtime");
      const consumed = await connection.query(
        "UPDATE trevio.company_preapprovals SET consumed_at=now(),company_id=$1 WHERE id=$2 RETURNING id",
        [company, preapproval],
      );
      assert.equal(consumed.rowCount, 1);
      await connection.query("COMMIT");
      // Even the permitted columns cannot recycle a consumed authorization.
      await connection.query("BEGIN");
      await connection.query("SET LOCAL ROLE trevio_runtime");
      assert.equal(
        (
          await connection.query(
            "UPDATE trevio.company_preapprovals SET consumed_at=NULL,company_id=NULL WHERE id=$1 RETURNING id",
            [preapproval],
          )
        ).rowCount,
        0,
      );
      await connection.query("ROLLBACK");
    } finally {
      await connection.query("ROLLBACK");
      connection.release();
    }
  } finally {
    await isolated?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
    if (createdRole) await admin.query("DROP ROLE trevio_runtime");
    await admin.end();
  }
});
