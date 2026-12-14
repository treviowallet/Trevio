import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../plugins/errors.js";
import { runPaymentRound, type WorkerDependencies } from "./round.js";

export function verifyWorkerSecret(
  authorization: string | undefined,
  configured: string | undefined,
) {
  const match = /^Bearer ([^\s]+)$/i.exec(authorization ?? "");
  if (
    !match ||
    !configured ||
    configured.length < 32 ||
    !timingSafeEqual(
      createHash("sha256").update(match[1]).digest(),
      createHash("sha256").update(configured).digest(),
    )
  )
    throw new ApiError(401, "WORKER_ACCESS_DENIED", "Worker authentication is required");
}
export function registerPaymentWorker(
  app: FastifyInstance,
  prisma: PrismaClient,
  env: Environment,
  dependencies: WorkerDependencies = {},
) {
  app.withTypeProvider<ZodTypeProvider>().post(
    "/internal/workers/payments/run",
    {
      onRequest: async (request) => {
        verifyWorkerSecret(request.headers.authorization, env.WORKER_SECRET);
      },
      schema: {
        body: z.strictObject({}).optional(),
        response: {
          200: z.strictObject({
            processed: z.number().int(),
            paymentJobs: z.number().int(),
            outboxJobs: z.number().int(),
            completed: z.number().int(),
            pending: z.number().int(),
            fenced: z.number().int(),
            recoveredLeases: z.number().int(),
            maxPendingAgeMs: z.number().nonnegative(),
            errors: z.number().int(),
          }),
        },
      },
    },
    async (request) => {
      const report = await runPaymentRound(prisma, env, dependencies);
      request.log.info({ ...report }, "Worker round completed");
      return report;
    },
  );
}
