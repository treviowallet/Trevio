import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";

export type PaymentLease = {
  id: string;
  companyId: string;
  expenseId: string | null;
  topUpOrderId: string | null;
  leaseToken: string;
  attempts: number;
  recovered: boolean;
  ageMs: number;
};
export type OutboxLease = {
  id: string;
  companyId: string;
  kind: string;
  leaseToken: string;
  attempts: number;
  recovered: boolean;
  ageMs: number;
};
export class LeaseLost extends Error {}
export async function claimPayment(
  prisma: PrismaClient,
  leaseMs: number,
): Promise<PaymentLease | null> {
  const token = randomUUID();
  const rows = await prisma.$queryRaw<PaymentLease[]>(Prisma.sql`
    WITH candidate AS (
      SELECT j.id, j.status='RUNNING' AS recovered FROM trevio.payment_jobs j
      WHERE (j.status IN ('READY','WAITING') AND j.next_run_at<=clock_timestamp())
         OR (j.status='RUNNING' AND j.lease_until<=clock_timestamp())
      ORDER BY EXISTS(SELECT 1 FROM trevio.blockchain_transactions b WHERE b.company_id=j.company_id
        AND (b.expense_id=j.expense_id OR b.top_up_order_id=j.top_up_order_id)
        AND b.kind IN ('EXPENSE_PAYMENT','SANDBOX_TOPUP') AND b.status IN ('PREPARED','SUBMITTED')) DESC,
        j.next_run_at,j.created_at,j.id FOR UPDATE OF j SKIP LOCKED LIMIT 1
    ) UPDATE trevio.payment_jobs j SET status='RUNNING', lease_token=${token}::uuid,
      lease_until=clock_timestamp()+${leaseMs}*interval '1 millisecond', updated_at=clock_timestamp()
      FROM candidate c WHERE j.id=c.id
      RETURNING j.id,j.company_id AS "companyId",j.expense_id AS "expenseId",j.top_up_order_id AS "topUpOrderId",
        j.lease_token AS "leaseToken",j.attempts,c.recovered,(EXTRACT(EPOCH FROM (clock_timestamp()-j.created_at))*1000)::double precision AS "ageMs"
  `);
  return rows[0] ?? null;
}
export async function claimOutbox(
  prisma: PrismaClient,
  leaseMs: number,
): Promise<OutboxLease | null> {
  const token = randomUUID();
  const rows = await prisma.$queryRaw<OutboxLease[]>(Prisma.sql`
    WITH candidate AS (
      SELECT id, status='RUNNING' AS recovered FROM trevio.outbox_messages
      WHERE kind IN ('INVITATION_DELIVERY','TREASURY_PROVISIONING','TREASURY_SYNC','COMPANY_NOTIFICATION') AND
        ((status IN ('READY','WAITING') AND next_run_at<=clock_timestamp()) OR (status='RUNNING' AND lease_until<=clock_timestamp()))
      ORDER BY CASE WHEN kind='TREASURY_SYNC' THEN 0 ELSE 1 END,next_run_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE trevio.outbox_messages j SET status='RUNNING', lease_token=${token}::uuid,
      lease_until=clock_timestamp()+${leaseMs}*interval '1 millisecond',updated_at=clock_timestamp()
      FROM candidate c WHERE j.id=c.id
      RETURNING j.id,j.company_id AS "companyId",j.kind,j.lease_token AS "leaseToken",j.attempts,c.recovered,
        (EXTRACT(EPOCH FROM (clock_timestamp()-j.created_at))*1000)::double precision AS "ageMs"
  `);
  return rows[0] ?? null;
}
export async function assertPaymentLease(tx: Transaction, lease: PaymentLease) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM trevio.payment_jobs WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp() FOR UPDATE`;
  if (!rows.length) throw new LeaseLost();
}
export const backoffMs = (attempts: number) => Math.min(60000, 5000 * 2 ** Math.min(attempts, 4));
export async function finishPaymentLease(
  tx: Transaction,
  lease: PaymentLease,
  status: "WAITING" | "DONE" | "INTERVENTION",
  code: string | null,
) {
  const changed =
    await tx.$executeRaw`UPDATE trevio.payment_jobs SET status=${status}::trevio."JobStatus",attempts=attempts+1,
    next_run_at=clock_timestamp()+${backoffMs(lease.attempts)}*interval '1 millisecond',lease_token=NULL,lease_until=NULL,last_error=${code},updated_at=clock_timestamp()
    WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp()`;
  if (changed !== 1) throw new LeaseLost();
}
export async function deferOutbox(prisma: PrismaClient, lease: OutboxLease, code: string) {
  await prisma.$executeRaw`UPDATE trevio.outbox_messages SET status='WAITING',attempts=attempts+1,
    next_run_at=clock_timestamp()+${backoffMs(lease.attempts)}*interval '1 millisecond',lease_token=NULL,lease_until=NULL,last_error=${code},updated_at=clock_timestamp()
    WHERE id=${lease.id}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until>clock_timestamp()`;
}
