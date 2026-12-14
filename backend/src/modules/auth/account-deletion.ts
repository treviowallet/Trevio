import type { FastifyInstance } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type { ZodTypeProvider } from "@fastify/type-provider-zod";
import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { AuthGateway } from "../../gateways/supabase-auth.js";
import type { AccountDeletionGateway } from "../../gateways/account-deletion.js";
import { ApiError } from "../../plugins/errors.js";

export async function finishAccountDeletion(
  prisma: PrismaClient,
  gateway: AccountDeletionGateway,
  userId: string,
): Promise<"DELETED" | "PENDING"> {
  const intent = await prisma.accountDeletion.findUnique({ where: { authUserId: userId } });
  if (!intent)
    throw new ApiError(409, "ACCOUNT_DELETION_NOT_REQUESTED", "No confirmed deletion request");
  if (intent.completedAt) return "DELETED";
  try {
    await gateway.deleteIdentity(userId);
    await prisma.accountDeletion.update({
      where: { authUserId: userId },
      data: { completedAt: new Date() },
    });
    return "DELETED";
  } catch {
    // Keep the durable intent and local access block when delivery is uncertain.
    return "PENDING";
  }
}

export function registerAccountDeletion(
  app: FastifyInstance,
  prisma: PrismaClient,
  auth: AuthGateway,
  gateway: AccountDeletionGateway,
) {
  app.register(async (scope) => {
    await scope.register(rateLimit, {
      global: true,
      max: 5,
      timeWindow: "15 minutes",
      errorResponseBuilder: () =>
        new ApiError(429, "AUTH_RATE_LIMITED", "Too many authentication attempts"),
    });
    scope.withTypeProvider<ZodTypeProvider>().delete(
      "/me/account",
      {
        schema: {
          body: z.strictObject({
            confirmationEmail: z.email().max(320),
            password: z.string().min(1).max(1024),
          }),
          response: {
            200: z.object({ status: z.literal("DELETED") }),
            202: z.object({ status: z.literal("PENDING") }),
          },
        },
      },
      async (request, reply) => {
        reply.header("Cache-Control", "no-store");
        const match = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? "");
        if (!match)
          throw new ApiError(401, "ACCESS_TOKEN_REQUIRED", "Provide a Bearer access token");
        // This route alone accepts a blocked identity to resume its own committed intent.
        const identity = await auth.authenticate(match[1]);
        if (!gateway.available())
          throw new ApiError(
            503,
            "ACCOUNT_DELETION_UNAVAILABLE",
            "Account deletion is temporarily unavailable",
          );
        if (
          !(await prisma.accountDeletion.findUnique({ where: { authUserId: identity.userId } }))
        ) {
          const user = await auth.currentUser(identity.token);
          if (
            user.userId !== identity.userId ||
            request.body.confirmationEmail.trim().toLowerCase() !== user.email.toLowerCase()
          )
            throw new ApiError(400, "ACCOUNT_EMAIL_MISMATCH", "Confirm the current account email");
          await gateway.verifyPassword(user.email, request.body.password, user.userId);
          await prisma.$transaction(async (tx) => {
            const memberships = await tx.membership.findMany({
              where: { authUserId: user.userId, status: "ACTIVE" },
              orderBy: { companyId: "asc" },
            });
            for (const membership of memberships)
              await tx.$queryRaw`SELECT id FROM trevio.companies WHERE id=${membership.companyId}::uuid FOR UPDATE`;
            await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${user.userId}::text, 61800))`;
            const current = await tx.membership.findMany({
              where: { authUserId: user.userId, status: "ACTIVE" },
            });
            if (
              current.some(
                (m) => !memberships.some((previous) => previous.companyId === m.companyId),
              )
            )
              throw new ApiError(
                409,
                "ACCOUNT_MEMBERSHIP_CHANGED",
                "Company access changed; retry deletion",
              );
            if (await tx.accountDeletion.findUnique({ where: { authUserId: user.userId } })) return;
            for (const membership of current.filter((m) => m.role === "ADMIN")) {
              if (await tx.treasury.count({ where: { companyId: membership.companyId } }))
                throw new ApiError(
                  409,
                  "ACCOUNT_WALLET_HANDOVER_REQUIRED",
                  "Wallet control must be resolved before account deletion",
                );
              const remaining = await tx.membership.count({
                where: {
                  companyId: membership.companyId,
                  role: "ADMIN",
                  status: "ACTIVE",
                  authUserId: { not: user.userId },
                },
              });
              if (!remaining)
                throw new ApiError(
                  409,
                  "ACCOUNT_LAST_ADMIN",
                  "Assign another administrator before deleting your account",
                );
            }
            await tx.accountDeletion.create({ data: { authUserId: user.userId } });
            await tx.membership.updateMany({
              where: { authUserId: user.userId, status: "ACTIVE" },
              data: { status: "INACTIVE" },
            });
            await tx.employee.updateMany({
              where: { authUserId: user.userId },
              data: { status: "INACTIVE", authorizationEpoch: { increment: 1 } },
            });
            await tx.invitation.updateMany({
              where: { email: user.email, status: "PENDING" },
              data: { status: "REVOKED" },
            });
            await tx.userProfile.deleteMany({ where: { authUserId: user.userId } });
            for (const membership of current)
              await tx.auditEvent.create({
                data: {
                  companyId: membership.companyId,
                  actorUserId: user.userId,
                  action: "ACCOUNT_DELETION_REQUESTED",
                  entityType: "Membership",
                  entityId: membership.id,
                  after: { status: "INACTIVE" },
                },
              });
          });
        }
        const status = await finishAccountDeletion(prisma, gateway, identity.userId);
        return status === "DELETED"
          ? reply.code(200).send({ status })
          : reply.code(202).send({ status });
      },
    );
  });
}
