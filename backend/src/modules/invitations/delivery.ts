import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { InvitationMailer } from "../../gateways/invitation-mail.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { systemClock, type Clock } from "../../utils/periods.js";
import { openSecret } from "../../utils/secret-envelope.js";
import { invitationHash, invitationTokenContext } from "./service.js";
import { requireApprovedCompany } from "../companies/access.js";

type DeliveryLease = { companyId: string; outboxId: string; leaseToken: string };
export async function runInvitationDelivery(
  prisma: PrismaClient,
  env: Environment,
  mailer: InvitationMailer,
  lease: DeliveryLease,
  signal: AbortSignal,
  clock: Clock = systemClock,
) {
  const rows = await prisma.$queryRaw<
    { payload: unknown }[]
  >`SELECT payload FROM trevio.outbox_messages WHERE id=${lease.outboxId}::uuid AND company_id=${lease.companyId}::uuid AND kind='INVITATION_DELIVERY' AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until > clock_timestamp()`;
  if (!rows.length) return { status: "FENCED" as const };
  const payload = z
    .strictObject({ invitationId: z.uuid(), encryptedEnvelope: z.unknown().optional() })
    .safeParse(rows[0].payload);
  if (!payload.success) return { status: "INVALID_JOB" as const };
  const invitation = await prisma.invitation.findFirst({
    where: { companyId: lease.companyId, id: payload.data.invitationId },
  });
  if (!invitation) return { status: "INVALID_JOB" as const };
  let failure: string | null = null;
  if (invitation.status === "PENDING" && invitation.expiresAt > clock()) {
    let plaintext: Buffer | undefined;
    try {
      signal.throwIfAborted();
      plaintext = openSecret(
        env.TREASURY_KEY_ENCRYPTION_KEY,
        invitationTokenContext(invitation.companyId, invitation.employeeId, invitation.id),
        payload.data.encryptedEnvelope,
      );
      const token = plaintext.toString();
      if (!/^[A-Za-z0-9_-]{43}$/.test(token) || invitationHash(token) !== invitation.tokenHash)
        throw new Error();
      const employee = await prisma.employee.findFirstOrThrow({
        where: { companyId: lease.companyId, id: invitation.employeeId },
      });
      const company = await prisma.company.findUniqueOrThrow({ where: { id: lease.companyId } });
      requireApprovedCompany(company);
      await mailer.send(
        {
          invitationId: invitation.id,
          employeeName: employee.name,
          companyName: company.displayName,
          email: invitation.email,
          token,
        },
        signal,
      );
      signal.throwIfAborted();
    } catch (error) {
      failure = signal.aborted
        ? "INVITATION_DELIVERY_DEADLINE"
        : error instanceof ApiError && error.code === "SMTP_UNAVAILABLE"
          ? "SMTP_UNAVAILABLE"
          : "INVITATION_DELIVERY_PENDING";
    } finally {
      plaintext?.fill(0);
    }
  }
  return financialTransaction(
    prisma,
    { companyId: lease.companyId, treasuryIds: [], employeeIds: [invitation.employeeId] },
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM trevio.invitations WHERE company_id=${lease.companyId}::uuid AND id=${invitation.id}::uuid FOR UPDATE`;
      const current = await tx.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
      const owned = await tx.$queryRaw<
        { attempts: number }[]
      >`SELECT attempts FROM trevio.outbox_messages WHERE id=${lease.outboxId}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until > clock_timestamp() FOR UPDATE`;
      if (!owned.length) return { status: "FENCED" as const };
      const inactive = current.status !== "PENDING" || current.expiresAt <= clock();
      if (current.status === "PENDING" && current.expiresAt <= clock())
        await tx.invitation.update({ where: { id: current.id }, data: { status: "EXPIRED" } });
      const status = failure && !inactive ? "WAITING" : "DONE";
      const delay = Math.min(60000, 5000 * 2 ** Math.min(owned[0].attempts, 4));
      const result =
        await tx.$executeRaw`UPDATE trevio.outbox_messages SET status=${status}::trevio."JobStatus", attempts=attempts+1, next_run_at=clock_timestamp()+${delay}*interval '1 millisecond', lease_token=NULL, lease_until=NULL, last_error=${status === "WAITING" ? failure : null}, payload=${JSON.stringify(status === "WAITING" ? rows[0].payload : { invitationId: current.id })}::jsonb, updated_at=clock_timestamp() WHERE id=${lease.outboxId}::uuid AND company_id=${lease.companyId}::uuid AND lease_token=${lease.leaseToken}::uuid AND lease_until > clock_timestamp()`;
      if (result !== 1) throw new DeliveryLeaseLost();
      return { status };
    },
  ).catch((error: unknown) => {
    if (error instanceof DeliveryLeaseLost) return { status: "FENCED" as const };
    throw error;
  });
}
class DeliveryLeaseLost extends Error {}
