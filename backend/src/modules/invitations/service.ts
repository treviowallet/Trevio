import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { CurrentUser } from "../../gateways/supabase-auth.js";
import type { Employee, Invitation, PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { lockMembership, requireAdmin, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { sealSecret } from "../../utils/secret-envelope.js";
import { systemClock, type Clock } from "../../utils/periods.js";
import { databaseTime } from "../../utils/database-clock.js";
import { lockCompanyAccess } from "../companies/access.js";

export const invitationAcceptSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const invitationTokenContext = (
  companyId: string,
  employeeId: string,
  invitationId: string,
) => ["INVITATION_TOKEN", companyId, employeeId, invitationId] as const;
export const invitationHash = (token: string) => createHash("sha256").update(token).digest("hex");
export function invitationDto(invitation: Invitation) {
  return {
    id: invitation.id,
    employeeId: invitation.employeeId,
    email: invitation.email,
    status: invitation.status,
    expiresAt: invitation.expiresAt.toISOString(),
    createdAt: invitation.createdAt.toISOString(),
  };
}

export async function revokePendingInvitations(
  tx: Transaction,
  companyId: string,
  employeeId: string,
  actorUserId?: string,
) {
  const old = await tx.invitation.findMany({
    where: { companyId, employeeId, status: "PENDING" },
    select: { id: true },
  });
  if (!old.length) return;
  await tx.invitation.updateMany({
    where: { companyId, employeeId, status: "PENDING" },
    data: { status: "REVOKED" },
  });
  await tx.outboxMessage.updateMany({
    where: {
      companyId,
      kind: "INVITATION_DELIVERY",
      deduplicationKey: { in: old.map((row) => row.id) },
    },
    data: {
      status: "DONE",
      leaseToken: null,
      leaseUntil: null,
      payload: { revoked: true },
      lastError: null,
    },
  });
  await tx.auditEvent.createMany({
    data: old.map((row) => ({
      companyId,
      actorUserId,
      action: "INVITATION_REVOKED",
      entityType: "Invitation",
      entityId: row.id,
      after: { employeeId },
    })),
  });
}
export async function enqueueInvitation(
  tx: Transaction,
  env: Environment,
  employee: Employee,
  now: Date,
  actorUserId: string,
) {
  if (employee.authUserId)
    throw new ApiError(409, "EMPLOYEE_ALREADY_BOUND", "Employee already has an accepted identity");
  await revokePendingInvitations(tx, employee.companyId, employee.id, actorUserId);
  const entropy = randomBytes(32);
  const token = entropy.toString("base64url");
  const plaintext = Buffer.from(token);
  try {
    const id = randomUUID();
    const invitation = await tx.invitation.create({
      data: {
        id,
        companyId: employee.companyId,
        employeeId: employee.id,
        email: employee.email,
        tokenHash: invitationHash(token),
        expiresAt: new Date(now.getTime() + env.INVITATION_TTL_SECONDS * 1000),
      },
    });
    const encryptedEnvelope = sealSecret(
      env.TREASURY_KEY_ENCRYPTION_KEY,
      invitationTokenContext(employee.companyId, employee.id, id),
      plaintext,
    );
    await tx.outboxMessage.create({
      data: {
        companyId: employee.companyId,
        kind: "INVITATION_DELIVERY",
        deduplicationKey: id,
        nextRunAt: await databaseTime(tx),
        payload: { invitationId: id, encryptedEnvelope },
      },
    });
    await tx.auditEvent.create({
      data: {
        companyId: employee.companyId,
        actorUserId,
        action: "INVITATION_CREATED",
        entityType: "Invitation",
        entityId: id,
        after: { employeeId: employee.id, expiresAt: invitation.expiresAt.toISOString() },
      },
    });
    return invitationDto(invitation);
  } finally {
    entropy.fill(0);
    plaintext.fill(0);
  }
}

export function invitationService(
  prisma: PrismaClient,
  env: Environment,
  clock: Clock = systemClock,
) {
  return {
    async create(scope: CompanyScope, employeeId: string) {
      requireAdmin(scope);
      const employee = await prisma.employee.findFirst({
        where: { companyId: scope.companyId, id: employeeId },
      });
      if (!employee) throw new ApiError(404, "NOT_FOUND", "Employee not found");
      return financialTransaction(
        prisma,
        { companyId: scope.companyId, treasuryIds: [], employeeIds: [employee.id] },
        async (tx) => {
          await lockMembership(tx, scope, true);
          const current = await tx.employee.findUniqueOrThrow({ where: { id: employee.id } });
          if (current.authUserId)
            throw new ApiError(
              409,
              "EMPLOYEE_ALREADY_BOUND",
              "Employee already has an accepted identity",
            );
          const invited = await tx.employee.update({
            where: { id: current.id },
            data: { status: "INVITED", authorizationEpoch: { increment: 1 } },
          });
          return enqueueInvitation(tx, env, invited, clock(), scope.actorUserId);
        },
      );
    },
    async accept(currentUser: CurrentUser, token: string) {
      const invitation = await prisma.invitation.findUnique({
        where: { tokenHash: invitationHash(token) },
      });
      if (!invitation) throw new ApiError(404, "INVITATION_NOT_FOUND", "Invitation not found");
      if (!currentUser.emailVerified)
        throw new ApiError(403, "VERIFIED_EMAIL_REQUIRED", "Verified current email is required");
      return financialTransaction(
        prisma,
        { companyId: invitation.companyId, treasuryIds: [], employeeIds: [invitation.employeeId] },
        async (tx) => {
          await lockCompanyAccess(tx, invitation.companyId);
          await tx.$queryRaw`SELECT id FROM trevio.invitations WHERE company_id=${invitation.companyId}::uuid AND id=${invitation.id}::uuid FOR UPDATE`;
          const latest = await tx.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
          if (latest.status === "ACCEPTED") {
            if (latest.acceptedByUserId !== currentUser.userId)
              throw new ApiError(
                409,
                "INVITATION_ALREADY_ACCEPTED",
                "Invitation belongs to a different identity",
              );
            return {
              companyId: latest.companyId,
              employeeId: latest.employeeId,
              status: "ACCEPTED" as const,
            };
          }
          if (latest.status !== "PENDING")
            throw new ApiError(409, "INVITATION_INACTIVE", "Invitation is not pending");
          if (latest.expiresAt <= clock())
            throw new ApiError(410, "INVITATION_EXPIRED", "Invitation has expired");
          if (currentUser.email.trim().toLowerCase() !== latest.email)
            throw new ApiError(
              403,
              "INVITATION_EMAIL_MISMATCH",
              "Current verified email does not match invitation",
            );
          const employee = await tx.employee.findUniqueOrThrow({
            where: { id: latest.employeeId },
          });
          if (
            employee.status !== "INVITED" ||
            employee.email !== latest.email ||
            (employee.authUserId && employee.authUserId !== currentUser.userId)
          )
            throw new ApiError(
              409,
              "EMPLOYEE_INVITATION_CONFLICT",
              "Employee invitation no longer matches current state",
            );
          // Serialize binding of this authenticated identity, including two different invitations.
          // executeRaw consumes the row count without deserializing PostgreSQL's void type.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${latest.companyId}:${currentUser.userId}`}, 0))`;
          const bound = await tx.employee.findFirst({
            where: { companyId: latest.companyId, authUserId: currentUser.userId },
          });
          if (bound && bound.id !== employee.id)
            throw new ApiError(
              409,
              "EMPLOYEE_IDENTITY_CONFLICT",
              "Identity already belongs to another employee",
            );
          const membership = await tx.membership.findUnique({
            where: {
              companyId_authUserId: { companyId: latest.companyId, authUserId: currentUser.userId },
            },
          });
          if (!membership)
            await tx.membership.create({
              data: {
                companyId: latest.companyId,
                authUserId: currentUser.userId,
                role: "EMPLOYEE",
              },
            });
          else if (membership.status !== "ACTIVE")
            await tx.membership.update({
              where: { id: membership.id },
              data: { status: "ACTIVE", role: "EMPLOYEE" },
            });
          // Existing ACTIVE ADMIN is already privileged; accepting its own employee invite
          // does not overwrite that role. Invitation itself only creates EMPLOYEE access.
          await tx.employee.update({
            where: { id: employee.id },
            data: {
              authUserId: currentUser.userId,
              status: "ACTIVE",
              authorizationEpoch: { increment: 1 },
            },
          });
          const acceptedAt = clock();
          if (latest.expiresAt <= acceptedAt)
            throw new ApiError(410, "INVITATION_EXPIRED", "Invitation has expired");
          await tx.invitation.update({
            where: { id: latest.id },
            data: { status: "ACCEPTED", acceptedAt, acceptedByUserId: currentUser.userId },
          });
          await tx.outboxMessage.updateMany({
            where: {
              companyId: latest.companyId,
              kind: "INVITATION_DELIVERY",
              deduplicationKey: latest.id,
            },
            data: {
              status: "DONE",
              leaseToken: null,
              leaseUntil: null,
              payload: { invitationId: latest.id },
              lastError: null,
            },
          });
          await tx.auditEvent.create({
            data: {
              companyId: latest.companyId,
              actorUserId: currentUser.userId,
              action: "INVITATION_ACCEPTED",
              entityType: "Invitation",
              entityId: latest.id,
              after: { employeeId: employee.id },
            },
          });
          return {
            companyId: latest.companyId,
            employeeId: employee.id,
            status: "ACCEPTED" as const,
          };
        },
      );
    },
  };
}
