import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout } from "node:timers/promises";
import { testEnvironmentInput } from "../tests/support/environment.ts";

async function unusedPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function smoke(mode) {
  const port = await unusedPort();
  const npmCli = process.env.npm_execpath;
  assert.ok(npmCli, "Run this smoke through npm run smoke:server");
  const child = spawn(process.execPath, [npmCli, "run", mode], {
    stdio: "ignore",
    env: {
      ...process.env,
      ...testEnvironmentInput,
      PORT: String(port),
      SUPABASE_SECRET_KEY: "",
      SMTP_HOST: "",
      SMTP_USER: "",
      SMTP_PASSWORD: "",
      INVITATION_FROM: "",
      DB_SSL_CA: "",
    },
  });
  let launchError;
  child.on("error", (error) => {
    launchError = error;
  });
  try {
    const deadline = Date.now() + 30000;
    let passed = false;
    while (Date.now() < deadline && child.exitCode === null && !launchError) {
      try {
        const result = await fetch(`http://127.0.0.1:${port}/health`, {
          signal: AbortSignal.timeout(1000),
        });
        assert.equal(result.status, 200);
        assert.deepEqual(await result.json(), { status: "ok" });
        passed = true;
        break;
      } catch {
        await setTimeout(100);
      }
    }
    assert.ok(passed, `npm run ${mode} did not serve /health`);
    process.stdout.write(`Server smoke passed: npm run ${mode}\n`);
  } finally {
    if (child.pid && child.exitCode === null) {
      if (process.platform === "win32") {
        const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
        });
        await new Promise((resolve) => {
          killer.on("exit", resolve);
          killer.on("error", resolve);
        });
      } else child.kill("SIGTERM");
    }
  }
}

await smoke("dev");
await smoke("start");
