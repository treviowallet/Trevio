import { readFile, mkdir, writeFile } from "node:fs/promises";
import { parse } from "dotenv";
import { Pool } from "pg";

// Explicit, read-only remote probe. Never migrate/seed/reset or load runtime env
// as test credentials. Output contains only metadata and stable error codes.
let pool;
let client;
const fail = (code) => {
  const error = new Error();
  error.probeCode = code;
  throw error;
};
const claims = (value) => {
  try {
    return JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString());
  } catch {
    fail("INVALID_PROBE_CREDENTIALS");
  }
};
try {
  if (process.argv.length > 3) fail("INVALID_PROBE_ARGUMENTS");
  const config = parse(
    await readFile(process.argv[2] ?? ".secrets/integration-supabase.env", "utf8").catch(() =>
      fail("DEDICATED_TEST_CONFIG_MISSING"),
    ),
  );
  const runtime = parse(await readFile(".env", "utf8"));
  const ref = config.INTEGRATION_SUPABASE_PROJECT_REF;
  if (config.INTEGRATION_SUPABASE_TEST_ONLY !== "true" || !/^[a-z0-9]{16,32}$/.test(ref ?? ""))
    fail("DEDICATED_TEST_TARGET_REQUIRED");
  const url = config.INTEGRATION_SUPABASE_URL?.replace(/\/$/, "");
  if (url !== `https://${ref}.supabase.co` || url === runtime.SUPABASE_URL?.replace(/\/$/, ""))
    fail("DEDICATED_TEST_TARGET_REQUIRED");
  const key = config.INTEGRATION_SUPABASE_PUBLISHABLE_KEY ?? "";
  if (!key.startsWith("sb_publishable_") && claims(key).role !== "anon")
    fail("PUBLISHABLE_KEY_REQUIRED");
  const jwt = config.INTEGRATION_SUPABASE_ACCESS_TOKEN ?? "";
  const identity = claims(jwt);
  if (
    identity.role !== "authenticated" ||
    identity.iss !== `${url}/auth/v1` ||
    identity.exp * 1000 <= Date.now()
  )
    fail("VALID_TEST_USER_JWT_REQUIRED");
  const databaseUrl = new URL(config.INTEGRATION_SUPABASE_DATABASE_URL);
  if (
    !/^postgres(ql)?:$/.test(databaseUrl.protocol) ||
    !(
      databaseUrl.hostname === `db.${ref}.supabase.co` ||
      (databaseUrl.hostname.endsWith(".pooler.supabase.com") &&
        decodeURIComponent(databaseUrl.username).endsWith(`.${ref}`))
    )
  )
    fail("TEST_DATABASE_PROJECT_MISMATCH");
  for (const parameter of ["sslmode", "sslcert", "sslkey", "sslrootcert"])
    databaseUrl.searchParams.delete(parameter);
  const user = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${jwt}` },
    signal: AbortSignal.timeout(10000),
  });
  if (!user.ok || (await user.json()).id !== identity.sub) fail("TEST_USER_AUTHENTICATION_FAILED");
  const ca = config.INTEGRATION_SUPABASE_DB_SSL_CA_FILE;
  pool = new Pool({
    connectionString: databaseUrl.toString(),
    max: 1,
    ssl: { rejectUnauthorized: true, ...(ca ? { ca: await readFile(ca, "utf8") } : {}) },
    connectionTimeoutMillis: 10000,
  });
  pool.on("error", () => {});
  client = await pool.connect();
  await client.query("BEGIN READ ONLY");
  await client.query("SET LOCAL statement_timeout = '10000ms'");
  const tables = (
    await client.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='trevio' AND tablename<>'_prisma_migrations' ORDER BY tablename",
    )
  ).rows.map((row) => row.tablename);
  if (tables.length < 25 || tables.length > 100) fail("TEST_SCHEMA_NOT_PREPARED");
  const grants = (
    await client.query(`SELECT r.rolname AS role, c.relname AS table,
    has_schema_privilege(r.rolname,'trevio','USAGE') AS schema_usage,
    has_table_privilege(r.rolname,c.oid,'SELECT,INSERT,UPDATE,DELETE') OR
    has_any_column_privilege(r.rolname,c.oid,'SELECT,INSERT,UPDATE') AS table_access
    FROM pg_roles r CROSS JOIN pg_class c
    WHERE r.rolname IN ('anon','authenticated') AND c.relnamespace='trevio'::regnamespace
    AND c.relkind='r' AND c.relname<>'_prisma_migrations' ORDER BY r.rolname,c.relname`)
  ).rows;
  if (
    grants.length !== tables.length * 2 ||
    grants.some((row) => row.schema_usage || row.table_access)
  )
    fail("DATA_API_GRANTS_ALLOW_ACCESS");
  await client.query("ROLLBACK");
  client.release();
  client = undefined;
  const probes = [];
  for (const role of ["anon", "authenticated"])
    for (const profile of ["public", "trevio"])
      for (const table of tables) {
        const response = await fetch(`${url}/rest/v1/${table}?select=id&limit=1`, {
          headers: {
            apikey: key,
            ...(role === "authenticated" ? { Authorization: `Bearer ${jwt}` } : {}),
            "Accept-Profile": profile,
          },
          signal: AbortSignal.timeout(10000),
        });
        let body;
        try {
          body = await response.json();
        } catch {
          fail("UNEXPECTED_DATA_API_RESPONSE");
        }
        // Reject network/auth failures as evidence. These codes mean schema excluded,
        // relation unavailable or SQL privileges denied; a 200 always fails the gate.
        if (
          ![401, 403, 404, 406].includes(response.status) ||
          !["PGRST106", "PGRST205", "42501"].includes(body.code)
        )
          fail("DATA_API_DENIAL_NOT_PROVEN");
        probes.push({ role, profile, table, httpStatus: response.status, code: body.code });
      }
  const generatedAt = new Date().toISOString();
  const file = `.secrets/data-api-proof-${generatedAt.replace(/[:.]/g, "-")}.json`;
  await mkdir(".secrets", { recursive: true });
  await writeFile(
    file,
    JSON.stringify(
      { generatedAt, projectRef: ref, readOnly: true, tables: tables.length, grants, probes },
      null,
      2,
    ) + "\n",
    { flag: "wx", mode: 0o600, flush: true },
  );
  console.log(
    JSON.stringify({
      status: "DENIED_AS_EXPECTED",
      file,
      tables: tables.length,
      probes: probes.length,
    }),
  );
} catch (error) {
  console.log(
    JSON.stringify({
      status: "BLOCKED_OR_FAILED",
      code: error.probeCode ?? "DATA_API_PROBE_CONFIGURATION_OR_NETWORK_FAILED",
    }),
  );
  process.exitCode = 1;
} finally {
  if (client) {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
  await pool?.end();
}
