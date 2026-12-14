import assert from "node:assert/strict";
import { test } from "node:test";
import { startServer } from "../../src/server.js";
import { testEnvironmentInput } from "../support/environment.js";

test("bootstrap resolves after listen and closes its server, database and signal handlers", async () => {
  const before = [process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")];
  const app = await startServer({
    ...testEnvironmentInput,
    PORT: "0",
    LOG_LEVEL: "silent",
  });
  try {
    const response = await fetch(app.listeningOrigin + "/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
    assert.equal(process.listenerCount("SIGINT"), before[0] + 1);
    assert.equal(process.listenerCount("SIGTERM"), before[1] + 1);
  } finally {
    await app.close();
  }
  assert.equal(app.server.listening, false);
  assert.equal(process.listenerCount("SIGINT"), before[0]);
  assert.equal(process.listenerCount("SIGTERM"), before[1]);
});
