import type { PrismaClient } from "../../generated/prisma/client.js";
import type { SmtpMailer, SmtpMessage } from "../../gateways/invitation-mail.js";
import type { OutboxLease } from "../workers/leases.js";
import { backoffMs, LeaseLost } from "../workers/leases.js";
import { companyNotificationSchema, type CompanyNotification } from "./notifications.js";

export function companyNotificationMail(
  id: string,
  frontendUrl: string,
  mail: CompanyNotification,
): SmtpMessage {
  const descriptions = {
    RECEIVED: "Cadastro recebido. Sua empresa aguarda análise da Trevio.",
    APPROVED: "Sua empresa foi aprovada para o piloto.",
    REJECTED: "A solicitação de acesso da sua empresa foi recusada.",
    SUSPENDED: "O acesso operacional da sua empresa foi suspenso.",
    REACTIVATED: "O acesso operacional da sua empresa foi reativado.",
  };
  return {
    id: `company-${id}`,
    email: mail.email,
    subject: "Atualização do acesso à Trevio",
    text: `${mail.companyName}\n\n${descriptions[mail.event]}\nRegistro em ${mail.occurredAt}.\n\nConsulte o estado atual da empresa na Trevio: ${new URL("/app", frontendUrl)}\n\nEste email não concede acesso nem substitui a autenticação.`,
  };
}

export async function runCompanyNotificationDelivery(
  prisma: PrismaClient,
  frontendUrl: string,
  mailer: SmtpMailer,
  lease: OutboxLease,
  signal: AbortSignal,
) {
  const row = await prisma.outboxMessage.findFirst({
    where: {
      id: lease.id,
      companyId: lease.companyId,
      kind: "COMPANY_NOTIFICATION",
      status: "RUNNING",
      leaseToken: lease.leaseToken,
    },
  });
  if (!row) return { status: "FENCED" };
  const parsed = companyNotificationSchema.safeParse(row.payload);
  let failure: string | null = parsed.success ? null : "INVALID_NOTIFICATION";
  if (parsed.success) {
    try {
      signal.throwIfAborted();
      // Prove lease ownership against the database clock immediately before delivery.
      const owned = await prisma.$queryRaw<
        { id: string }[]
      >`SELECT id FROM trevio.outbox_messages WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp()`;
      if (!owned.length) return { status: "FENCED" };
      await mailer.send(companyNotificationMail(row.id, frontendUrl, parsed.data), signal);
      signal.throwIfAborted();
    } catch {
      failure = "COMPANY_EMAIL_PENDING";
    }
  }
  const status = !parsed.success ? "INTERVENTION" : failure ? "WAITING" : "DONE";
  const changed =
    await prisma.$executeRaw`UPDATE trevio.outbox_messages SET status=${status}::trevio."JobStatus", attempts=attempts+1, next_run_at=clock_timestamp()+${backoffMs(lease.attempts)}*interval '1 millisecond', lease_token=NULL, lease_until=NULL, last_error=${failure}, updated_at=clock_timestamp() WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp()`;
  if (changed !== 1) throw new LeaseLost();
  return { status };
}
