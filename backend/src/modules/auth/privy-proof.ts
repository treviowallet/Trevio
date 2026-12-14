import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import { privyUserIdSchema, type PrivyIdentityGateway } from "../../gateways/privy-identity.js";
import { ApiError } from "../../plugins/errors.js";
import rateLimit from "@fastify/rate-limit";
import {
  proofResourceId,
  type PrivyWalletProofGateway,
} from "../../gateways/privy-wallet-proof.js";

export function registerPrivyIdentityProof(
  app: FastifyInstance,
  auth: AuthGateway,
  privy: PrivyIdentityGateway,
  wallets?: PrivyWalletProofGateway,
  authorizeCompany?: (request: FastifyRequest) => Promise<unknown>,
) {
  app.register(async (scope) => {
    scope.addHook("onRequest", async (_request, reply) => {
      reply.header("Cache-Control", "no-store");
    });
    await scope.register(rateLimit, {
      global: true,
      max: 10,
      timeWindow: 60000,
      errorResponseBuilder: () =>
        new ApiError(429, "AUTH_RATE_LIMITED", "Too many authentication attempts"),
    });
    scope.withTypeProvider<ZodTypeProvider>().post(
      "/onboarding/privy/identity",
      {
        schema: {
          body: z.strictObject({ privyUserId: privyUserIdSchema }),
          response: {
            200: z.object({
              supabaseUserId: z.uuid(),
              privyUserId: privyUserIdSchema,
              linked: z.literal(true),
              paymentsEnabled: z.literal(false),
            }),
          },
        },
      },
      async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const bearer = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "");
        if (!bearer)
          throw new ApiError(401, "ACCESS_TOKEN_REQUIRED", "Provide a Bearer access token");
        const identity = await auth.authenticate(bearer[1]);
        const current = await auth.currentUser(identity.token);
        if (current.userId !== identity.userId || !current.emailVerified)
          throw new ApiError(403, "VERIFIED_EMAIL_REQUIRED", "A confirmed email is required");
        await authorizeCompany?.(request);
        await privy.verifyLink(identity.userId, request.body.privyUserId);
        return {
          supabaseUserId: identity.userId,
          privyUserId: request.body.privyUserId,
          linked: true as const,
          paymentsEnabled: false as const,
        };
      },
    );
    const walletResponse = z.object({
      walletId: proofResourceId,
      walletAddress: z.string(),
      ownerQuorumId: proofResourceId,
      signerQuorumId: proofResourceId,
      controllerVerified: z.literal(true),
      delegation: z.enum(["NONE", "SCOPED", "SCOPED_TRANSACTION", "UNEXPECTED"]),
      policyId: proofResourceId.nullable(),
      paymentsEnabled: z.literal(false),
    });
    scope.withTypeProvider<ZodTypeProvider>().post(
      "/onboarding/privy/wallet",
      {
        schema: {
          body: z.strictObject({
            privyUserId: privyUserIdSchema,
            action: z.enum(["prepare", "inspect", "prepare-policy", "prepare-transaction-policy"]),
          }),
          response: {
            200: z.union([
              walletResponse,
              z.object({ policyId: proofResourceId, signerQuorumId: proofResourceId }),
            ]),
          },
        },
      },
      async (request) => {
        const bearer = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "");
        if (!bearer)
          throw new ApiError(401, "ACCESS_TOKEN_REQUIRED", "Provide a Bearer access token");
        const identity = await auth.authenticate(bearer[1]);
        const current = await auth.currentUser(identity.token);
        if (identity.userId !== current.userId || !current.emailVerified)
          throw new ApiError(403, "VERIFIED_EMAIL_REQUIRED", "A confirmed email is required");
        await authorizeCompany?.(request);
        await privy.verifyLink(identity.userId, request.body.privyUserId);
        if (!wallets)
          throw new ApiError(503, "PRIVY_PROOF_UNAVAILABLE", "Wallet proof is unavailable");
        if (request.body.action === "prepare-transaction-policy") {
          if (!wallets.prepareTransactionPolicy)
            throw new ApiError(503, "PRIVY_PROOF_UNAVAILABLE", "Transaction policy is unavailable");
          return wallets.prepareTransactionPolicy(identity.userId, request.body.privyUserId);
        }
        return request.body.action === "prepare-policy"
          ? wallets.preparePolicy(identity.userId, request.body.privyUserId)
          : wallets.wallet(
              identity.userId,
              request.body.privyUserId,
              request.body.action === "prepare",
            );
      },
    );
  });
}
