import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { createDatabase, databasePoolConfig } from "../../src/plugins/database.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";

test("Prisma adapter queries the isolated PostgreSQL and app shutdown closes its one pool", async () => {
  const env = { ...testEnvironment, DATABASE_URL: requireTestDatabase() };
  const database = createDatabase(env);
  const app = buildApp({ env, database, logger: false });
  try {
    const rows = await database.prisma.$queryRaw<{ value: number }[]>`SELECT 1::integer AS value`;
    assert.equal(rows[0].value, 1);
    assert.equal(database.pool.options.max, 3);
    await app.inject("/health");
    await app.inject("/health");
    assert.ok(database.pool.totalCount <= 3);
  } finally {
    await app.close();
  }
  await database.close();
  assert.equal(database.pool.totalCount, 0);
  await assert.rejects(() => database.pool.query("SELECT 1"), /end on the pool/);
});

test("explicit TLS policy cannot be downgraded by sslmode in a connection string", () => {
  const options = databasePoolConfig({
    ...testEnvironment,
    DATABASE_URL: `${requireTestDatabase()}?sslmode=no-verify`,
    DB_SSL: "verify",
  });
  assert.deepEqual(options.ssl, { rejectUnauthorized: true });
  assert.ok(!options.connectionString?.includes("sslmode"));
});

test("shutdown also closes a pool that never acquired a connection", async () => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  await database.close();
  await assert.rejects(() => database.pool.query("SELECT 1"), /end on the pool/);
});
