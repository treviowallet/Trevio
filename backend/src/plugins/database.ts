import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type PoolConfig } from "pg";
import { PrismaClient } from "../generated/prisma/client.js";
import type { Environment } from "../config/env.js";

export function databasePoolConfig(env: Environment): PoolConfig {
  const url = new URL(env.DATABASE_URL);
  // TLS has one authority: explicit server config. URL sslmode can override pg ssl.
  for (const parameter of ["sslmode", "sslcert", "sslkey", "sslrootcert"]) {
    url.searchParams.delete(parameter);
  }
  return {
    connectionString: url.toString(),
    max: env.DB_POOL_MAX,
    connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS,
    idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
    statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
    ssl:
      env.DB_SSL === "verify"
        ? { rejectUnauthorized: true, ...(env.DB_SSL_CA ? { ca: env.DB_SSL_CA } : {}) }
        : false,
  };
}

export function createDatabase(env: Environment, onPoolError: () => void = () => {}) {
  const pool = new Pool(databasePoolConfig(env));
  pool.on("error", onPoolError);
  const adapter = new PrismaPg(pool, { schema: "trevio" });
  const prisma = new PrismaClient({ adapter });
  let closing: Promise<void> | undefined;
  return {
    prisma,
    pool,
    close: () => (closing ??= prisma.$disconnect().finally(() => pool.end())),
  };
}

export type Database = ReturnType<typeof createDatabase>;
export type Transaction = Parameters<Parameters<Database["prisma"]["$transaction"]>[0]>[0];
