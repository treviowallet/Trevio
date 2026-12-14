import { readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? files(resolve(directory, entry.name))
        : entry.name.endsWith(".test.ts")
          ? [resolve(directory, entry.name)]
          : [],
    ),
  );
  return nested.flat().sort();
}

const groups = process.argv.slice(2);
const selected = groups.length ? groups : ["unit", "http"];
if (selected.some((group) => !["unit", "http", "integration"].includes(group))) {
  throw new Error("Unknown test group");
}
if (selected.includes("integration")) {
  const { requireTestDatabase } = await import("../tests/support/database.ts");
  requireTestDatabase();
}
const tests = (await Promise.all(selected.map((group) => files(resolve("tests", group))))).flat();
if (!tests.length) throw new Error("No tests exist for the selected groups");
// Integration files share schema DDL (security grants/RLS), so run files in order.
// Concurrency scenarios inside a file still use independent DB connections.
const concurrency = selected.includes("integration") ? ["--test-concurrency=1"] : [];
const child = spawn(process.execPath, ["--import", "tsx", "--test", ...concurrency, ...tests], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "test" },
});
child.on("error", () => {
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
