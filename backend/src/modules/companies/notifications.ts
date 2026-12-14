import { z } from "zod";
import type { Company } from "../../generated/prisma/client.js";
import type { Transaction } from "../../plugins/database.js";
import { databaseTime } from "../../utils/database-clock.js";

export const companyNotificationSchema = z.strictObject({
  event: z.enum(["RECEIVED", "APPROVED", "REJECTED", "SUSPENDED", "REACTIVATED"]),
  email: z.email(),
  companyName: z.string().min(1).max(200),
  occurredAt: z.iso.datetime(),
});
export type CompanyNotification = z.infer<typeof companyNotificationSchema>;

export async function enqueueCompanyNotification(
  tx: Transaction,
  company: Company,
  event: CompanyNotification["event"],
) {
  // Legacy records have no verified contact. Operator must supply it explicitly.
  if (!company.contactEmail) return;
  const now = await databaseTime(tx);
  await tx.outboxMessage.create({
    data: {
      companyId: company.id,
      kind: "COMPANY_NOTIFICATION",
      deduplicationKey: `${company.accessVersion}:${event}`,
      nextRunAt: now,
      payload: companyNotificationSchema.parse({
        event,
        email: company.contactEmail,
        companyName: company.displayName,
        occurredAt: now.toISOString(),
      }),
    },
  });
}
