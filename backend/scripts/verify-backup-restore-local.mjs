import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { requireTestDatabase } from "../tests/support/database.ts";
import { testEnvironment, testEnvironmentInput } from "../tests/support/environment.ts";
import { companyFixture } from "../tests/support/fixtures.ts";
import { createDatabase } from "../src/plugins/database.ts";
import { prepareTestDatabase } from "./prepare-test-database.mjs";

// No dotenv/runtime URL. Only fresh loopback *_test databases and synthetic rows.
const execute = promisify(execFile);
const container = "trevio-postgres-test";
const suffix = randomUUID().replaceAll("-", "");
const sourceName = `trevio_restore_${suffix}_source_test`;
const restoredName = `trevio_restore_${suffix}_restored_test`;
const dump = `/tmp/trevio-restore-${suffix}.dump`;
const created = new Set();
let admin, source, restored;
async function docker(args) {
  return execute("docker", ["exec", container, ...args], {
    timeout: 60000,
    maxBuffer: 1024 * 1024,
  });
}
function checkedName(name) {
  assert([sourceName, restoredName].includes(name));
  assert(/^trevio_restore_[a-f0-9]{32}_(source|restored)_test$/.test(name));
  return `"${name}"`;
}
async function snapshot(pool) {
  const tables = await pool.query(`SELECT schemaname,tablename FROM pg_tables
    WHERE schemaname='trevio' OR (schemaname='public' AND tablename='_prisma_migrations')
    ORDER BY schemaname,tablename`);
  const rows = [];
  for (const table of tables.rows) {
    assert(/^[a-z_]+$/.test(table.schemaname) && /^[a-z_]+$/.test(table.tablename));
    const data = await pool.query(`SELECT count(*)::int AS count,
      md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' ORDER BY row_to_json(t)::text),'')) AS digest
      FROM "${table.schemaname}"."${table.tablename}" t`);
    rows.push({ table: `${table.schemaname}.${table.tablename}`, ...data.rows[0] });
  }
  return rows;
}
try {
  const target = requireTestDatabase();
  const url = new URL(target);
  // These Docker tools refer to this one published disposable test service.
  assert.equal(url.port, "55432");
  assert.equal(decodeURIComponent(url.username), "test");
  admin = new Pool({ connectionString: target, ssl: false, max: 1 });
  for (const name of [sourceName, restoredName]) {
    await admin.query(`CREATE DATABASE ${checkedName(name)}`);
    created.add(name);
  }
  url.pathname = `/${sourceName}`;
  const sourceUrl = url.toString();
  await prepareTestDatabase({ ...testEnvironmentInput, TEST_DATABASE_URL: sourceUrl });
  source = createDatabase({ ...testEnvironment, DATABASE_URL: sourceUrl });
  await companyFixture(source.prisma);
  const security = await readFile(new URL("../sql/security.sql", import.meta.url), "utf8");
  await source.pool.query(security);
  const before = await snapshot(source.pool);
  await docker(["pg_dump", "-U", "test", "-Fc", "--no-owner", "--no-acl", "-f", dump, sourceName]);
  await docker([
    "pg_restore",
    "-U",
    "test",
    "--no-owner",
    "--no-acl",
    "--exit-on-error",
    "-d",
    restoredName,
    dump,
  ]);
  url.pathname = `/${restoredName}`;
  restored = new Pool({ connectionString: url.toString(), ssl: false, max: 1 });
  // A portable no-ACL dump needs the reviewed runtime grants reapplied explicitly.
  await restored.query(security);
  assert.deepEqual(await snapshot(restored), before);
  const constraints = await restored.query(`SELECT count(*)::int AS count FROM pg_constraint
    WHERE connamespace='trevio'::regnamespace AND NOT convalidated`);
  assert.equal(constraints.rows[0].count, 0);
  console.log(
    JSON.stringify({
      status: "PASS",
      tablesCompared: before.length,
      rowsCompared: before.reduce((sum, table) => sum + table.count, 0),
      dataDigestsMatch: true,
      constraintsValidated: true,
      runtimeSecurityReapplied: true,
      syntheticDataOnly: true,
      remoteDatabaseTouched: false,
    }),
  );
} catch {
  console.log(JSON.stringify({ status: "BLOCKED", code: "LOCAL_RESTORE_CHECK_FAILED" }));
  process.exitCode = 1;
} finally {
  await source?.close();
  await restored?.end();
  let cleanupFailed = false;
  for (const name of created) {
    try {
      await admin.query(`DROP DATABASE ${checkedName(name)}`);
    } catch {
      cleanupFailed = true;
    }
  }
  if (admin) {
    try {
      await docker(["rm", "-f", "--", dump]);
    } catch {
      cleanupFailed = true;
    }
  }
  await admin?.end();
  if (cleanupFailed) {
    console.log(JSON.stringify({ status: "BLOCKED", code: "LOCAL_RESTORE_CLEANUP_REQUIRED" }));
    process.exitCode = 1;
  }
}
