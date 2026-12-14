import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  createInvitationMailer,
  createSmtpMailer,
  type SmtpMailer,
  type InvitationMailer,
} from "../../gateways/invitation-mail.js";
import { runCompanyNotificationDelivery } from "../companies/delivery.js";
import { runInvitationDelivery } from "../invitations/delivery.js";
import {
  runTreasuryProvisioning,
  type ProvisioningDependencies,
} from "../treasuries/provisioning.js";
import { RoundDeadline, type MonotonicClock } from "./deadline.js";
import {
  claimPayment,
  claimOutbox,
  deferOutbox,
  finishPaymentLease,
  LeaseLost,
  type OutboxLease,
} from "./leases.js";
import { runExpensePayment, type PaymentDependencies } from "./payment.js";
import { runTopupPayment } from "./topup.js";

export type WorkerDependencies = PaymentDependencies & {
  provisioning?: ProvisioningDependencies;
  mailer?: InvitationMailer;
  notificationMailer?: SmtpMailer;
  sync?: (lease: OutboxLease, signal: AbortSignal) => Promise<{ status: string }>;
  monotonicClock?: MonotonicClock;
  discoverSyncJobs?: () => Promise<void>;
};
export async function runPaymentRound(
  prisma: PrismaClient,
  env: Environment,
  dependencies: WorkerDependencies = {},
) {
  const deadline = new RoundDeadline(env.WORKER_BUDGET_MS, dependencies.monotonicClock);
  const report = {
    processed: 0,
    paymentJobs: 0,
    outboxJobs: 0,
    completed: 0,
    pending: 0,
    fenced: 0,
    recoveredLeases: 0,
    maxPendingAgeMs: 0,
    errors: 0,
  };
  if (dependencies.discoverSyncJobs && deadline.canStart()) await dependencies.discoverSyncJobs();
  function record(status: string, lease: { ageMs: number; recovered: boolean }) {
    report.processed++;
    if (status === "ERROR") report.errors++;
    if (status === "DONE") report.completed++;
    else if (status === "FENCED") report.fenced++;
    else report.pending++;
    if (lease.recovered) report.recoveredLeases++;
    report.maxPendingAgeMs = Math.max(report.maxPendingAgeMs, Number(lease.ageMs));
  }
  async function payment() {
    if (!deadline.canStart()) return false;
    const lease = await claimPayment(prisma, env.WORKER_LEASE_MS);
    if (!lease) return false;
    let status: string;
    try {
      status = await (lease.topUpOrderId ? runTopupPayment : runExpensePayment)(
        prisma,
        env,
        dependencies,
        lease,
        deadline,
      );
    } catch {
      report.errors++;
      try {
        await prisma.$transaction((tx) =>
          finishPaymentLease(tx, lease, "WAITING", "WORKER_OPERATION_PENDING"),
        );
        status = "WAITING";
      } catch (error) {
        if (!(error instanceof LeaseLost)) throw error;
        status = "FENCED";
      }
    }
    report.paymentJobs++;
    record(status, lease);
    return true;
  }
  // Financial reconciliation has the first slots. At most one outbox effect per
  // round uses <=20% of its time, leaving remaining slots to financial work.
  const financialSlots = Math.max(1, env.WORKER_BATCH_SIZE - 1);
  for (let i = 0; i < financialSlots && report.processed < env.WORKER_BATCH_SIZE; i++)
    if (!(await payment())) break;
  if (report.processed < env.WORKER_BATCH_SIZE && deadline.canStart()) {
    const lease = await claimOutbox(prisma, env.WORKER_LEASE_MS);
    if (lease) {
      let status: string;
      try {
        status = (
          await deadline.run(
            async (signal) => {
              const scoped = {
                companyId: lease.companyId,
                outboxId: lease.id,
                leaseToken: lease.leaseToken,
              };
              if (lease.kind === "COMPANY_NOTIFICATION")
                return runCompanyNotificationDelivery(
                  prisma,
                  env.FRONTEND_URL,
                  dependencies.notificationMailer ?? createSmtpMailer(env),
                  lease,
                  signal,
                );
              if (lease.kind === "INVITATION_DELIVERY")
                return runInvitationDelivery(
                  prisma,
                  env,
                  dependencies.mailer ?? createInvitationMailer(env),
                  scoped,
                  signal,
                );
              if (lease.kind === "TREASURY_PROVISIONING")
                return runTreasuryProvisioning(
                  prisma,
                  env,
                  dependencies.provisioning ?? {},
                  scoped,
                  signal,
                );
              if (dependencies.sync) return dependencies.sync(lease, signal);
              await deferOutbox(prisma, lease, "SYNCHRONIZATION_GATEWAY_UNAVAILABLE");
              return { status: "WAITING" };
            },
            Math.min(4000, env.WORKER_BUDGET_MS / 5),
          )
        ).status;
      } catch {
        report.errors++;
        await deferOutbox(prisma, lease, "OUTBOX_OPERATION_PENDING");
        status = "WAITING";
      }
      report.outboxJobs++;
      record(status, lease);
    }
  }
  while (report.processed < env.WORKER_BATCH_SIZE && (await payment())) {
    /* bounded, awaited */
  }
  return report;
}
