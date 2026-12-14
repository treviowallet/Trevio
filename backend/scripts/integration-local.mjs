import { spawn } from "node:child_process";
import { prepareTestDatabase } from "./prepare-test-database.mjs";
import { requireTestDatabase } from "../tests/support/database.ts";

const target = requireTestDatabase({
  TEST_DATABASE_URL:
    process.env.TEST_DATABASE_URL ?? "postgresql://test:test@127.0.0.1:55432/trevio_test",
});
const env = {
  ...process.env,
  NODE_ENV: "test",
  TEST_DATABASE_URL: target,
  DATABASE_URL: target,
  DIRECT_DATABASE_URL: target,
  DB_SSL: "disable",
};
await prepareTestDatabase(env);
const child = spawn(process.execPath, ["--import", "tsx", "scripts/test.mjs", "integration"], {
  stdio: "inherit",
  env,
});
child.on("error", () => {
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
