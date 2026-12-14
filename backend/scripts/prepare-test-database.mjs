import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { requireTestDatabase } from "../tests/support/database.ts";

export async function prepareTestDatabase(input = process.env) {
  const target = requireTestDatabase(input);
  const url = new URL(target);
  url.searchParams.set("schema", "trevio");
  // This function never loads .env and validates the target before any DDL.
  const pool = new Pool({ connectionString: target, ssl: false });
  try {
    await pool.query("CREATE SCHEMA IF NOT EXISTS trevio");
  } finally {
    await pool.end();
  }
  await new Promise((done, reject) => {
    const child = spawn(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      {
        stdio: "inherit",
        env: {
          ...input,
          NODE_ENV: "test",
          DATABASE_URL: target,
          DIRECT_DATABASE_URL: url.toString(),
          DB_SSL: "disable",
        },
      },
    );
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? done() : reject(new Error("Test migrations failed"))));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareTestDatabase();
}
