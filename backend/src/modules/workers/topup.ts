import type { Environment } from "../../config/env.js";
import type { PrismaClient, BlockchainTransaction } from "../../generated/prisma/client.js";
import type { TransferStatus } from "../../gateways/payments.js";
import { ApiError } from "../../plugins/errors.js";
import { financialTransaction } from "../../utils/financial-locks.js";
import { signerResolver } from "../treasuries/signers.js";
import { assertPaymentLease, finishPaymentLease, LeaseLost, type PaymentLease } from "./leases.js";
import { preparedSchema, type PaymentDependencies } from "./payment.js";
import type { RoundDeadline } from "./deadline.js";
import { requireSandboxMode } from "../topups/mode.js";
import { checkCompanyAccess, lockCompanyAccess } from "../companies/access.js";

export async function settleTopup(
  prisma: PrismaClient,
  lease: PaymentLease,
  attempt: BlockchainTransaction,
  outcome: Extract<TransferStatus, { status: "FINALIZED" | "FAILED" }>,
) {
  return financialTransaction(
    prisma,
    { companyId: lease.companyId, treasuryIds: [attempt.treasuryId] },
    async (tx) => {
      await assertPaymentLease(tx, lease);
      const current = await tx.blockchainTransaction.findFirstOrThrow({
        where: {
          companyId: lease.companyId,
          id: attempt.id,
          topUpOrderId: lease.topUpOrderId,
          kind: "SANDBOX_TOPUP",
        },
      });
      const order = await tx.topUpOrder.findFirstOrThrow({
        where: { companyId: lease.companyId, id: lease.topUpOrderId! },
      });
      const quote = await tx.topUpQuote.findFirstOrThrow({
        where: { companyId: lease.companyId, id: order.quoteId },
      });
      const treasury = await tx.treasury.findFirstOrThrow({
        where: { companyId: lease.companyId, id: order.treasuryId },
      });
      if (
        !order.paidAt ||
        current.treasuryId !== order.treasuryId ||
        current.amountAtomic !== quote.usdcAmountAtomic ||
        current.destinationWalletAddress !== treasury.walletAddress ||
        current.sourceWalletAddress === treasury.walletAddress ||
        current.tokenMint !== treasury.tokenMint ||
        current.network !== treasury.network
      )
        throw new ApiError(409, "PAYMENT_PROVENANCE_CONFLICT", "Invalid sandbox delivery proof");
      if (["FINALIZED", "FAILED"].includes(current.status)) {
        await finishPaymentLease(
          tx,
          lease,
          order.status === "COMPLETED" ? "DONE" : "INTERVENTION",
          current.failureCode,
        );
        return;
      }
      if (!["PREPARED", "SUBMITTED"].includes(current.status))
        throw new ApiError(409, "PAYMENT_STATE_CONFLICT", "Attempt is no longer active");
      if (
        outcome.status === "FINALIZED" &&
        (!Number.isFinite(outcome.finalizedAt.getTime()) ||
          outcome.finalizedAt > new Date() ||
          outcome.slot < 0n)
      )
        throw new ApiError(502, "INVALID_PAYMENT_PROOF", "Invalid finalized proof");
      await tx.blockchainTransaction.update({
        where: { id: current.id },
        data:
          outcome.status === "FINALIZED"
            ? {
                status: "FINALIZED",
                slot: outcome.slot,
                finalizedAt: outcome.finalizedAt,
                failureCode: null,
              }
            : { status: "FAILED", failureCode: outcome.failureCode },
      });
      await tx.topUpOrder.update({
        where: { id: order.id },
        data:
          outcome.status === "FINALIZED"
            ? { status: "COMPLETED", settledAt: outcome.finalizedAt }
            : { status: "DELIVERY_FAILED" },
      });
      await tx.auditEvent.create({
        data: {
          companyId: lease.companyId,
          action: outcome.status === "FINALIZED" ? "TOPUP_COMPLETED" : "TOPUP_DELIVERY_FAILED",
          entityType: "TopUpOrder",
          entityId: order.id,
          after: { attemptId: current.id, signature: current.signature },
        },
      });
      await finishPaymentLease(
        tx,
        lease,
        outcome.status === "FINALIZED" ? "DONE" : "INTERVENTION",
        outcome.status === "FINALIZED" ? null : outcome.failureCode,
      );
    },
  );
}

export async function runTopupPayment(
  prisma: PrismaClient,
  env: Environment,
  dependencies: PaymentDependencies,
  lease: PaymentLease,
  deadline: RoundDeadline,
) {
  async function defer(code: string, intervention = false) {
    await prisma.$transaction((tx) =>
      finishPaymentLease(tx, lease, intervention ? "INTERVENTION" : "WAITING", code),
    );
    return "WAITING";
  }
  try {
    const order = await prisma.topUpOrder.findFirst({
      where: { companyId: lease.companyId, id: lease.topUpOrderId! },
    });
    if (!order) return await defer("PAYMENT_OWNER_UNAVAILABLE", true);
    if (order.status === "COMPLETED") {
      await prisma.$transaction((tx) => finishPaymentLease(tx, lease, "DONE", null));
      return "DONE";
    }
    if (!order.paidAt || ["AWAITING_PAYMENT", "EXPIRED", "CANCELLED"].includes(order.status))
      return await defer("PAYMENT_NOT_CONFIRMED", true);
    if (order.status === "DELIVERY_FAILED") return await defer("DELIVERY_FAILED", true);
    if (!dependencies.fundingGateway) return await defer("FUNDING_GATEWAY_UNAVAILABLE");
    let attempt = await prisma.blockchainTransaction.findFirst({
      where: {
        companyId: lease.companyId,
        topUpOrderId: order.id,
        kind: "SANDBOX_TOPUP",
        status: { in: ["PREPARED", "SUBMITTED"] },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!attempt) {
      requireSandboxMode(env);
      await checkCompanyAccess(prisma, lease.companyId);
      const quote = await prisma.topUpQuote.findFirstOrThrow({
        where: { companyId: lease.companyId, id: order.quoteId },
      });
      const treasury = await prisma.treasury.findFirstOrThrow({
        where: { companyId: lease.companyId, id: order.treasuryId },
      });
      if (treasury.status !== "ACTIVE") return await defer("TREASURY_NOT_OPERATIONAL");
      if (!deadline.canStart()) return await defer("WORKER_DEADLINE");
      const prepared = await signerResolver(prisma, env, dependencies.funding).withFunding(
        async (signer) => {
          const result = await deadline.run((signal) =>
            dependencies.fundingGateway!.prepareTransfer(
              {
                network: "devnet",
                tokenMint: env.USDC_MINT,
                sourceWalletAddress: signer.address,
                destinationWalletAddress: treasury.walletAddress,
                amountAtomic: quote.usdcAmountAtomic,
              },
              signer,
              signal,
            ),
          );
          if (result.sourceWalletAddress !== signer.address)
            throw new ApiError(
              502,
              "INVALID_PREPARED_TRANSFER",
              "Prepared source does not match funding signer",
            );
          return result;
        },
      );
      const parsed = preparedSchema.safeParse(prepared);
      if (!parsed.success)
        throw new ApiError(502, "INVALID_PREPARED_TRANSFER", "Invalid prepared delivery");
      attempt = await financialTransaction(
        prisma,
        { companyId: lease.companyId, treasuryIds: [treasury.id] },
        async (tx) => {
          await lockCompanyAccess(tx, lease.companyId);
          await assertPaymentLease(tx, lease);
          const current = await tx.topUpOrder.findFirstOrThrow({
            where: { companyId: lease.companyId, id: order.id },
          });
          const target = await tx.treasury.findUniqueOrThrow({ where: { id: treasury.id } });
          if (
            !current.paidAt ||
            current.status !== "PAYMENT_CONFIRMED" ||
            target.status !== "ACTIVE" ||
            target.attemptVersion !== treasury.attemptVersion
          )
            throw new ApiError(
              409,
              "DELIVERY_STATE_CHANGED",
              "Delivery changed during preparation",
            );
          if (
            prepared.amountAtomic !== quote.usdcAmountAtomic ||
            prepared.destinationWalletAddress !== target.walletAddress ||
            prepared.sourceWalletAddress === target.walletAddress ||
            prepared.network !== target.network ||
            prepared.tokenMint !== target.tokenMint
          )
            throw new ApiError(
              502,
              "INVALID_PREPARED_TRANSFER",
              "Prepared delivery does not match order",
            );
          const saved = await tx.blockchainTransaction.create({
            data: {
              ...parsed.data,
              companyId: lease.companyId,
              treasuryId: treasury.id,
              topUpOrderId: order.id,
              kind: "SANDBOX_TOPUP",
              status: "PREPARED",
            },
          });
          await tx.treasury.update({
            where: { id: treasury.id },
            data: { attemptVersion: { increment: 1 } },
          });
          await tx.topUpOrder.update({ where: { id: order.id }, data: { status: "DELIVERING" } });
          await tx.auditEvent.create({
            data: {
              companyId: lease.companyId,
              action: "TOPUP_DELIVERY_PREPARED",
              entityType: "TopUpOrder",
              entityId: order.id,
              after: { attemptId: saved.id, signature: saved.signature },
            },
          });
          await assertPaymentLease(tx, lease);
          return saved;
        },
      );
    }
    if (!deadline.canStart()) return await defer("WORKER_DEADLINE");
    const outcome = await deadline.run((signal) =>
      dependencies.fundingGateway!.getTransferStatus(attempt!, signal),
    );
    if (outcome.status === "FINALIZED" || outcome.status === "FAILED") {
      await settleTopup(prisma, lease, attempt, outcome);
      return outcome.status === "FINALIZED" ? "DONE" : "WAITING";
    }
    if (outcome.status === "EXPIRED") {
      if (
        !outcome.historicalSearch ||
        !outcome.signatureAbsent ||
        attempt.lastValidBlockHeight === null ||
        outcome.finalizedBlockHeight <= attempt.lastValidBlockHeight
      )
        return await defer("EXPIRATION_NOT_PROVEN", lease.attempts >= 12);
      await financialTransaction(
        prisma,
        { companyId: lease.companyId, treasuryIds: [order.treasuryId] },
        async (tx) => {
          await assertPaymentLease(tx, lease);
          const changed = await tx.blockchainTransaction.updateMany({
            where: {
              companyId: lease.companyId,
              id: attempt!.id,
              status: { in: ["PREPARED", "SUBMITTED"] },
            },
            data: { status: "EXPIRED", failureCode: "BLOCKHASH_EXPIRED_PROVEN" },
          });
          if (changed.count !== 1) throw new LeaseLost();
          await tx.topUpOrder.update({
            where: { id: order.id },
            data: { status: "PAYMENT_CONFIRMED" },
          });
          await tx.auditEvent.create({
            data: {
              companyId: lease.companyId,
              action: "TOPUP_EXPIRATION_PROVEN",
              entityType: "TopUpOrder",
              entityId: order.id,
              after: { attemptId: attempt!.id, signature: attempt!.signature },
            },
          });
          await finishPaymentLease(tx, lease, "WAITING", "BLOCKHASH_EXPIRED_PROVEN");
        },
      );
      return "WAITING";
    }
    if (outcome.status === "UNKNOWN")
      return await defer("PAYMENT_RECONCILIATION_UNKNOWN", lease.attempts >= 12);
    if (!deadline.canStart()) return await defer("WORKER_DEADLINE");
    await prisma.$transaction((tx) => assertPaymentLease(tx, lease));
    requireSandboxMode(env);
    await checkCompanyAccess(prisma, lease.companyId);
    await deadline.run((signal) => dependencies.fundingGateway!.broadcast(attempt!, signal));
    await financialTransaction(
      prisma,
      { companyId: lease.companyId, treasuryIds: [order.treasuryId] },
      async (tx) => {
        await assertPaymentLease(tx, lease);
        await tx.blockchainTransaction.updateMany({
          where: { companyId: lease.companyId, id: attempt!.id, status: "PREPARED" },
          data: { status: "SUBMITTED", submittedAt: new Date() },
        });
        await finishPaymentLease(tx, lease, "WAITING", "AWAITING_FINALIZED");
      },
    );
    return "WAITING";
  } catch (error) {
    if (error instanceof LeaseLost) return "FENCED";
    const code =
      error instanceof ApiError &&
      [
        "INSUFFICIENT_USDC",
        "INSUFFICIENT_SOL",
        "FUNDING_SIGNER_UNAVAILABLE",
        "TREASURY_NOT_OPERATIONAL",
        "DELIVERY_STATE_CHANGED",
      ].includes(error.code)
        ? error.code
        : "PAYMENT_OPERATION_PENDING";
    try {
      return await defer(code);
    } catch (lost) {
      if (lost instanceof LeaseLost) return "FENCED";
      throw lost;
    }
  }
}
