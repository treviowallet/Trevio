import assert from "node:assert/strict";
import { test } from "node:test";
import { requireTestDatabase } from "../support/database.js";

test("integration tests require an explicit isolated test database", () => {
  assert.throws(() => requireTestDatabase({}), /TEST_DATABASE_URL is required/);
  for (const value of [
    "not-a-url",
    "postgresql://user:secret@production/db",
    "postgresql://user:secret@localhost/trevio",
    "https://localhost/trevio_test",
  ]) {
    assert.throws(() => requireTestDatabase({ TEST_DATABASE_URL: value }));
  }
  const value = "postgresql://test:test@127.0.0.1:55432/trevio_test";
  assert.equal(requireTestDatabase({ TEST_DATABASE_URL: value }), value);
  assert.throws(() =>
    requireTestDatabase({ TEST_DATABASE_URL: value, DATABASE_URL: value, NODE_ENV: "production" }),
  );
});
