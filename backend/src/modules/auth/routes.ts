import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import {
  signupResultSchema,
  sessionResultSchema,
  type SessionGateway,
} from "../../gateways/supabase-session.js";
import { ApiError } from "../../plugins/errors.js";

const credentialsSchema = z.strictObject({
  email: z
    .email()
    .max(320)
    .transform((email) => email.trim().toLowerCase()),
  password: z.string().min(1).max(1024),
});
const refreshSchema = z.strictObject({ refresh_token: z.string().min(1).max(8192) });

export function registerSessions(app: FastifyInstance, env: Environment, gateway: SessionGateway) {
  if (env.NODE_ENV === "production") return;
  app.register(async (scope) => {
    // Encapsulation keeps attempt limits and cache headers off business routes.
    scope.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "no-store");
      reply.header("Pragma", "no-cache");
    });
    scope.addHook("onSend", async (_request, reply, payload) => {
      reply.header("Cache-Control", "no-store");
      return payload;
    });
    await scope.register(rateLimit, {
      global: true,
      max: env.AUTH_RATE_LIMIT_MAX,
      timeWindow: env.AUTH_RATE_LIMIT_WINDOW_MS,
      errorResponseBuilder: () =>
        new ApiError(429, "AUTH_RATE_LIMITED", "Too many authentication attempts"),
    });
    const routes = scope.withTypeProvider<ZodTypeProvider>();
    routes.post(
      "/auth/signup",
      { schema: { body: credentialsSchema, response: { 200: signupResultSchema } } },
      async (request) => gateway.signup(request.body),
    );
    routes.post(
      "/auth/login",
      { schema: { body: credentialsSchema, response: { 200: sessionResultSchema } } },
      async (request) => gateway.login(request.body),
    );
    routes.post(
      "/auth/refresh",
      { schema: { body: refreshSchema, response: { 200: sessionResultSchema } } },
      async (request) => gateway.refresh(request.body.refresh_token),
    );
  });
}
