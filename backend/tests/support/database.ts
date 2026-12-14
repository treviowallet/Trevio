export function requireTestDatabase(input: NodeJS.ProcessEnv = process.env): string {
  const value = input.TEST_DATABASE_URL;
  if (!value) throw new Error("TEST_DATABASE_URL is required for integration tests");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Invalid TEST_DATABASE_URL");
  }
  if (
    !/^postgres(ql)?:$/.test(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    !/^\/[a-z0-9_]+_test$/i.test(url.pathname)
  ) {
    throw new Error("Integration tests require a loopback PostgreSQL database named *_test");
  }
  if (value === input.DATABASE_URL && input.NODE_ENV !== "test") {
    throw new Error("Refusing a runtime database outside NODE_ENV=test");
  }
  return value;
}
