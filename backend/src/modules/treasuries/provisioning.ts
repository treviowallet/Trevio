import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { lockTreasury } from "./observations.js";
import { signerResolver, type FundingSignerSource, type ServerSigner } from "./signers.js";
import { checkCompanyAccess, lockCompanyAccess } from "../companies/access.js";
import type { SolanaNetwork } from "../../config/solana-network.js";

export interface TreasuryProvisioningGateway {
  // Resolves/creates the ATA idempotently and checks cluster/mint/fee payer externally.
  // RPCs never run while a database transaction holds a financial lock.
  provision(
    input: { walletAddress: string; network: SolanaNetwork; tokenMint: string },
    signers: { treasury: ServerSigner; feePayer: ServerSigner },
    signal?: AbortSignal,
  ): Promise<
    | {
        status: "READY";
        walletAddress: string;
        network: SolanaNetwork;
        tokenMint: string;
        tokenAccountAddress: string;
        feePayerAddress: string;
        feePayerLamports: bigint;
        requiredFeeLamports: bigint;
      }
    | { status: "PENDING"; code: "INSUFFICIENT_SOL" | "ATA_PENDING" | "RPC_UNAVAILABLE" }
  >;
}
export type ProvisioningLease = { companyId: string; outboxId: string; leaseToken: string };
export type ProvisioningDependencies = {
  gateway?: TreasuryProvisioningGateway;
  funding?: FundingSignerSource;
  // Trusted operational choice; no client request can select a funding signer.
  feePayer?: "treasury" | "sandbox-funding";
};

// Consumes an already claimed lease. The bounded worker will own acquisition/scheduling.
export async function runTreasuryProvisioning(
  prisma: PrismaClient,
  env: Environment,
  dependencies: ProvisioningDependencies,
  lease: ProvisioningLease,
  signal?: AbortSignal,
) {
  const rows = await prisma.$queryRaw<
    { payload: unknown }[]
  >`SELECT payload FROM trevio.outbox_messages WHERE id=${lease.outboxId}::uuid AND company_id=${lease.companyId}::uuid AND kind='TREASURY_PROVISIONING' AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until > clock_timestamp()`;
  if (!rows.length) return { status: "FENCED" as const };
  const payload = z.strictObject({ treasuryId: z.uuid() }).safeParse(rows[0].payload);
  // Payload is produced only by the server. Invalid rows need explicit operational repair.
  if (!payload.success) return { status: "INVALID_JOB" as const };
  const scope = { companyId: lease.companyId, treasuryId: payload.data.treasuryId };
  const treasury = await prisma.treasury.findFirst({
    where: { companyId: scope.companyId, id: scope.treasuryId },
  });
  if (!treasury) return { status: "INVALID_JOB" as const };
  let failure: string | null = null;
  let feePayerAddress: string | null = null;
  if (treasury.status !== "ACTIVE" && treasury.status !== "INACTIVE") {
    await checkCompanyAccess(prisma, lease.companyId);
    if (!dependencies.gateway) failure = "PROVISIONING_GATEWAY_UNAVAILABLE";
    else {
      try {
        const resolver = signerResolver(prisma, env, dependencies.funding);
        await resolver.withTreasury(scope.companyId, scope.treasuryId, async (signer) => {
          const provision = async (feePayer: ServerSigner) => {
            const result = await dependencies.gateway!.provision(
              {
                walletAddress: treasury.walletAddress,
                network: env.SOLANA_NETWORK,
                tokenMint: env.USDC_MINT,
              },
              { treasury: signer, feePayer },
              signal,
            );
            if (result.status === "PENDING") {
              failure = ["INSUFFICIENT_SOL", "ATA_PENDING", "RPC_UNAVAILABLE"].includes(result.code)
                ? result.code
                : "PROVISIONING_RETRY";
              return;
            }
            if (
              result.walletAddress !== treasury.walletAddress ||
              result.network !== env.SOLANA_NETWORK ||
              result.tokenMint !== env.USDC_MINT ||
              !result.tokenAccountAddress ||
              result.feePayerAddress !== feePayer.address ||
              result.requiredFeeLamports <= 0n ||
              result.feePayerLamports < result.requiredFeeLamports
            ) {
              failure = "PROVISIONING_VERIFICATION_FAILED";
              return;
            }
            feePayerAddress = feePayer.address;
          };
          if (dependencies.feePayer === "sandbox-funding") {
            if (env.SOLANA_NETWORK !== "devnet")
              throw new Error("Sandbox payer is unavailable on mainnet");
            await resolver.withFunding(async (funding) => {
              if (funding.address === signer.address) throw new Error();
              return provision(funding);
            });
          } else await provision(signer);
        });
      } catch {
        failure = "PROVISIONING_RETRY";
      }
    }
  }
  return prisma
    .$transaction(async (tx) => {
      await lockCompanyAccess(tx, lease.companyId);
      const current = await lockTreasury(tx, scope);
      const owned = await tx.$queryRaw<
        { id: string; attempts: number }[]
      >`SELECT id, attempts FROM trevio.outbox_messages WHERE id=${lease.outboxId}::uuid AND company_id=${lease.companyId}::uuid AND status='RUNNING' AND lease_token=${lease.leaseToken}::uuid AND lease_until > clock_timestamp() FOR UPDATE`;
      if (!owned.length) return { status: "FENCED" as const };
      const skipped = current.status === "INACTIVE" || current.status === "ACTIVE";
      const status = !skipped && failure ? "WAITING" : "DONE";
      if (!skipped) {
        await tx.treasury.update({
          where: { id: current.id },
          data: { status: failure ? "PROVISIONING_FAILED" : "ACTIVE" },
        });
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            action: failure ? "TREASURY_PROVISIONING_PENDING" : "TREASURY_PROVISIONED",
            entityType: "Treasury",
            entityId: current.id,
            after: {
              status: failure ? "PROVISIONING_FAILED" : "ACTIVE",
              code: failure,
              feePayerAddress,
              feePayerKind: dependencies.feePayer ?? "treasury",
            },
          },
        });
      }
      const delay = Math.min(60000, 5000 * 2 ** Math.min(owned[0].attempts, 4));
      // A last-moment lease loss at this guard rolls back state and audit as well.
      const changed =
        await tx.$executeRaw`UPDATE trevio.outbox_messages SET status=${status}::trevio."JobStatus", attempts=attempts+1, next_run_at=clock_timestamp()+${delay}*interval '1 millisecond', lease_token=NULL, lease_until=NULL, last_error=${status === "WAITING" ? failure : null}, updated_at=clock_timestamp() WHERE id=${lease.outboxId}::uuid AND company_id=${lease.companyId}::uuid AND lease_token=${lease.leaseToken}::uuid AND lease_until > clock_timestamp()`;
      if (changed !== 1) throw new ProvisioningLeaseLost();
      return { status };
    })
    .catch((error: unknown) => {
      if (error instanceof ProvisioningLeaseLost) return { status: "FENCED" as const };
      throw error;
    });
}
class ProvisioningLeaseLost extends Error {}
