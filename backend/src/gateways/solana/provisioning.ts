import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type TransactionMessageBytesBase64,
} from "@solana/kit";
import { getCreateAssociatedTokenIdempotentInstruction } from "@solana-program/token";
import type { Environment } from "../../config/env.js";
import type { TreasuryProvisioningGateway } from "../../modules/treasuries/provisioning.js";
import { ApiError } from "../../plugins/errors.js";
import { createSolanaContext, type SolanaContext } from "./rpc.js";
import type { ServerSigner } from "../../modules/treasuries/signers.js";

type ProvisionResult = Awaited<ReturnType<TreasuryProvisioningGateway["provision"]>>;
export type SolanaProvisioningGateway = TreasuryProvisioningGateway & {
  provisionRecipient(
    walletAddress: string,
    feePayer: ServerSigner,
    signal?: AbortSignal,
  ): Promise<ProvisionResult>;
};

export function createSolanaProvisioningGateway(
  env: Environment,
  context: SolanaContext = createSolanaContext(env),
): SolanaProvisioningGateway {
  async function provisionWallet(
    walletAddress: string,
    feePayer: ServerSigner,
    signal?: AbortSignal,
  ): Promise<ProvisionResult> {
    try {
      return await context.operation(async (current) => {
        const mintSlot = await context.verifyEnvironment(current);
        const wallet = await context.tokenWallet(walletAddress, current, mintSlot);
        const latest = await context.rpc
          .getLatestBlockhash({ commitment: "finalized", minContextSlot: wallet.slot })
          .send({ abortSignal: current });
        const instruction = getCreateAssociatedTokenIdempotentInstruction({
          payer: feePayer,
          ata: wallet.tokenAccountAddress,
          owner: wallet.walletAddress,
          mint: context.mint,
        });
        const message = pipe(
          createTransactionMessage({ version: 0 }),
          (message) => setTransactionMessageFeePayerSigner(feePayer, message),
          (message) => setTransactionMessageLifetimeUsingBlockhash(latest.value, message),
          (message) => appendTransactionMessageInstructions([instruction], message),
        );
        const messageBase64 = getBase64Decoder().decode(
          compileTransaction(message).messageBytes,
        ) as TransactionMessageBytesBase64;
        const estimate = await context.rpc
          .getFeeForMessage(messageBase64, {
            commitment: "finalized",
            minContextSlot: wallet.slot,
          })
          .send({ abortSignal: current });
        if (estimate.value === null)
          throw new ApiError(502, "INVALID_NETWORK_FEE", "Solana fee could not be estimated");
        const fees = await context.feePayer(
          feePayer.address,
          estimate.value,
          wallet.exists ? 0 : 1,
          current,
        );
        let ready = wallet;
        if (!wallet.exists) {
          const signed = await signTransactionMessageWithSigners(message, {
            abortSignal: current,
          });
          current.throwIfAborted();
          const signature = await context.rpc
            .sendTransaction(getBase64EncodedWireTransaction(signed), {
              encoding: "base64",
              preflightCommitment: "finalized",
              skipPreflight: false,
              maxRetries: 0n,
            })
            .send({ abortSignal: current });
          if (signature !== getSignatureFromTransaction(signed))
            throw new ApiError(
              502,
              "INVALID_RPC_RESPONSE",
              "Solana submission could not be verified",
            );
          // Submission alone does not activate a Treasury. Retry the same ATA until
          // its actual initialized account can be read at finalized commitment.
          ready = await context.tokenWallet(walletAddress, current, wallet.slot);
        }
        if (!ready.exists) return { status: "PENDING" as const, code: "ATA_PENDING" as const };
        return {
          status: "READY" as const,
          walletAddress: wallet.walletAddress,
          network: env.SOLANA_NETWORK,
          tokenMint: context.mint,
          tokenAccountAddress: ready.tokenAccountAddress,
          ...fees,
        };
      }, signal);
    } catch (error) {
      return {
        status: "PENDING",
        code:
          error instanceof ApiError && error.code === "INSUFFICIENT_SOL"
            ? "INSUFFICIENT_SOL"
            : "RPC_UNAVAILABLE",
      };
    }
  }
  return {
    provision(input, signers, signal) {
      if (
        input.network !== env.SOLANA_NETWORK ||
        input.tokenMint !== context.mint ||
        input.walletAddress !== signers.treasury.address ||
        (env.SOLANA_NETWORK === "mainnet" && signers.feePayer.address !== signers.treasury.address)
      )
        return Promise.resolve({ status: "PENDING", code: "RPC_UNAVAILABLE" });
      return provisionWallet(input.walletAddress, signers.feePayer, signal);
    },
    // Recipient ownership is public input; ATA creation needs only the fee payer's
    // signature. Payment preparation will include ATA creation in its signed
    // transfer instead of calling this broadcasting helper (task 10.4).
    provisionRecipient: provisionWallet,
  };
}
