import "dotenv/config";
import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { parse } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { parseEnvironment } from "../src/config/env.ts";
import { createDatabase } from "../src/plugins/database.ts";

// Read-only metadata and zero-row Data API probes. Never logs credentials or rows.
let db, auth;
try {
  const { values } = parseArgs({ options: { "test-user": { type: "boolean" } } });
  const url = process.env.OPERATOR_DATABASE_URL;
  if (!url) throw new Error("Private metadata credential required");
  const env = parseEnvironment({ ...process.env, DATABASE_URL: url });
  db = createDatabase(env);
  const connection = await db.pool.connect();
  let tables, privileges, defaults, functions;
  try {
    await connection.query("BEGIN READ ONLY");
    tables = (
      await connection.query(`
      SELECT n.nspname AS schema, c.relname AS name, c.relrowsecurity AS rls
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind IN ('r','p') AND
        (n.nspname='trevio' OR (n.nspname='public' AND c.relname='_prisma_migrations'))
      ORDER BY n.nspname,c.relname
    `)
    ).rows;
    privileges = (
      await connection.query(`
      SELECT r.rolname AS role, n.nspname AS schema, c.relname AS name
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      CROSS JOIN pg_roles r
      WHERE c.relkind IN ('r','p') AND
        (n.nspname='trevio' OR (n.nspname='public' AND c.relname='_prisma_migrations'))
        AND r.rolname IN ('anon','authenticated','service_role') AND
        (has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
         OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
    `)
    ).rows;
    defaults = (
      await connection.query(`
      SELECT count(*)::int AS count FROM pg_default_acl d
      LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
      CROSS JOIN LATERAL aclexplode(d.defaclacl) a
      LEFT JOIN pg_roles r ON r.oid=a.grantee
      WHERE (n.nspname='trevio' OR d.defaclnamespace=0)
        AND d.defaclobjtype IN ('r','S')
        AND (a.grantee=0 OR r.rolname IN ('anon','authenticated','service_role'))
    `)
    ).rows[0].count;
    functions = (
      await connection.query(`
      SELECT count(*)::int AS count FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace
      CROSS JOIN pg_roles r
      WHERE n.nspname='trevio' AND p.prosecdef
        AND r.rolname IN ('anon','authenticated')
        AND has_function_privilege(r.oid,p.oid,'EXECUTE')
    `)
    ).rows[0].count;
    await connection.query("ROLLBACK");
  } finally {
    await connection.query("ROLLBACK");
    connection.release();
  }
  if (
    !tables.some((t) => t.schema === "trevio") ||
    !tables.some((t) => t.name === "_prisma_migrations")
  )
    throw new Error("Expected schema and ledger missing");
  const identities = [{ name: "publishable", token: null }];
  if (values["test-user"]) {
    const credentials = parse(await readFile(new URL("../.env.ui-test.local", import.meta.url)));
    auth = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const result = await auth.auth.signInWithPassword({
      email: credentials.UI_TEST_PRIMARY_EMAIL,
      password: credentials.UI_TEST_PRIMARY_PASSWORD,
    });
    if (result.error || !result.data.session) throw new Error("Test identity unavailable");
    identities.push({ name: "authenticated", token: result.data.session.access_token });
  }
  const probes = [];
  for (const identity of identities) {
    let denied = 0,
      unexpected = 0;
    for (const table of tables) {
      const response = await fetch(
        `${env.SUPABASE_URL}/rest/v1/${encodeURIComponent(table.name)}?select=*&limit=0`,
        {
          redirect: "error",
          signal: AbortSignal.timeout(8000),
          headers: {
            apikey: env.SUPABASE_PUBLISHABLE_KEY,
            "Accept-Profile": table.schema,
            ...(identity.token ? { Authorization: `Bearer ${identity.token}` } : {}),
          },
        },
      );
      const body = await response.json().catch(() => ({}));
      const blocked =
        ([401, 403].includes(response.status) && body.code === "42501") ||
        (response.status === 404 && body.code === "PGRST205") ||
        (response.status === 406 && body.code === "PGRST106");
      if (blocked) denied++;
      else unexpected++;
    }
    probes.push({ identity: identity.name, denied, unexpected });
  }
  const report = {
    tablesChecked: tables.length,
    tablesWithoutRls: tables.filter((t) => !t.rls).length,
    dataApiRoleGrants: privileges.length,
    unsafeDefaultGrants: defaults,
    callablePrivateSecurityDefiners: functions,
    probes,
    metadataReadOnly: true,
  };
  const passed =
    report.tablesWithoutRls === 0 &&
    privileges.length === 0 &&
    defaults === 0 &&
    functions === 0 &&
    probes.every((p) => p.unexpected === 0);
  console.log(JSON.stringify({ status: passed ? "PASS" : "BLOCKED", ...report }));
  if (!passed) process.exitCode = 1;
} catch {
  console.log(JSON.stringify({ status: "BLOCKED", code: "DATA_API_CHECK_INCOMPLETE" }));
  process.exitCode = 1;
} finally {
  if (auth) await auth.auth.signOut({ scope: "local" }).catch(() => {});
  await db?.close();
}
