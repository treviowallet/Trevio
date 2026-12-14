import "dotenv/config";
import { pathToFileURL } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./application.js";
import { EnvironmentError, parseEnvironment } from "./config/env.js";
import { createDatabase } from "./plugins/database.js";
import { createSolanaProvisioningGateway } from "./gateways/solana/provisioning.js";
import { createSolanaContext } from "./gateways/solana/rpc.js";
import { createSolanaPaymentGateway } from "./gateways/solana/payments.js";
import { createSolanaFundingGateway } from "./gateways/solana/funding.js";
import { createSolanaDepositScanner } from "./gateways/solana/deposits.js";
import { createFileFundingSignerSource } from "./gateways/funding-signer-source.js";
import {
  ensureSynchronizationJobs,
  runTreasurySynchronization,
} from "./modules/treasuries/synchronization.js";

export function createServer(input: NodeJS.ProcessEnv = process.env): FastifyInstance {
  const env = parseEnvironment(input);
  const database = createDatabase(env, () => process.stderr.write("Database pool error\n"));
  const context = createSolanaContext(env);
  const gateway = createSolanaPaymentGateway(env, context);
  const funding = createFileFundingSignerSource(env);
  const scanner = createSolanaDepositScanner(env, context);
  const app = buildApp({
    env,
    database,
    worker: {
      gateway,
      funding,
      fundingGateway: createSolanaFundingGateway(env, funding, context),
      provisioning: { gateway: createSolanaProvisioningGateway(env, context) },
      discoverSyncJobs: () => ensureSynchronizationJobs(database.prisma),
      sync: (lease, signal) =>
        runTreasurySynchronization(database.prisma, env, gateway, lease, signal, scanner),
    },
  });
  const shutdown = () => {
    void app.close().catch(() => {
      process.stderr.write("Backend shutdown failed\n");
      process.exitCode = 1;
    });
  };
  app.addHook("onClose", async () => {
    process.removeListener("SIGINT", shutdown);
    process.removeListener("SIGTERM", shutdown);
  });
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return app;
}

export async function startServer(
  input: NodeJS.ProcessEnv = process.env,
): Promise<FastifyInstance> {
  const env = parseEnvironment(input);
  const app = createServer(input);
  try {
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    await app.close();
    throw error;
  }
  return app;
}

const vercelApp = process.env.VERCEL === "1" ? createServer() : undefined;
if (vercelApp) await vercelApp.ready();
export default vercelApp?.server;

if (
  process.env.VERCEL !== "1" &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  void startServer().catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof EnvironmentError ? error.message : "Backend startup failed"}\n`,
    );
    process.exitCode = 1;
  });
}
