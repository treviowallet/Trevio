import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { serializerCompiler, validatorCompiler } from "@fastify/type-provider-zod";
import type { FastifyInstance } from "fastify";
import type { Environment } from "../config/env.js";
import { ApiError } from "./errors.js";

export function registerHttp(app: FastifyInstance, env: Environment): void {
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  const corsOptions = {
    allowedHeaders: ["Authorization", "Content-Type", "X-Company-Id", "Idempotency-Key"],
    exposedHeaders: ["X-Request-Id"],
    methods: ["GET", "HEAD", "POST", "PATCH", "DELETE", "OPTIONS"],
    credentials: false,
  };
  app.register(cors, {
    delegator: (request, callback) => {
      const origin = request.headers.origin;
      const sameOrigin = `${request.protocol}://${request.host}`;
      if (!origin || origin === new URL(env.FRONTEND_URL).origin || origin === sameOrigin)
        callback(null, { ...corsOptions, origin: true });
      else callback(new ApiError(403, "ORIGIN_NOT_ALLOWED", "Origin is not allowed"));
    },
  });
  app.register(helmet);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("X-Request-Id", request.id);
  });
  app.addHook("onResponse", async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        route: request.routeOptions.url ?? "unmatched",
        statusCode: reply.statusCode,
      },
      "Request completed",
    );
  });
}
