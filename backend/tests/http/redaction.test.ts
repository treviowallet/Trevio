import assert from "node:assert/strict";
import { test } from "node:test";
import { buildApp } from "../../src/application.js";
import { loggerOptions } from "../../src/utils/logging.js";
import { testEnvironment } from "../support/environment.js";

test("structured logs redact root/nested credentials and HTTP bodies while keeping public signatures", async (t) => {
  const logs: string[] = [];
  const app = buildApp({
    env: testEnvironment,
    logger: {
      ...loggerOptions("info"),
      stream: {
        write(line: string) {
          logs.push(line);
        },
      },
    },
  });
  t.after(() => app.close());
  const sentinel = "private-redaction-sentinel";
  app.log.info(
    {
      password: sentinel,
      encryptedEnvelope: sentinel,
      configuration: {
        DATABASE_URL: sentinel,
        WORKER_SECRET: sentinel,
        PRIVY_APP_SECRET: sentinel,
        PRIVY_WALLET_KEY: sentinel,
        PRIVY_AUTHORIZATION_PRIVATE_KEY: sentinel,
      },
      session: { nested: { refresh_token: sentinel } },
      req: { headers: { authorization: sentinel, cookie: sentinel }, body: { token: sentinel } },
      res: { body: { privateKey: sentinel } },
      signature: "public-devnet-signature",
    },
    "redaction probe",
  );
  assert(!logs.join("").includes(sentinel));
  assert(logs.join("").includes("public-devnet-signature"));
  assert(logs.join("").includes("[Redacted]"));
});
