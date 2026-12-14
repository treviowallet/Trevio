import type { BlockchainTransaction } from "../generated/prisma/client.js";
import type { ServerSigner } from "../modules/treasuries/signers.js";
import type { SolanaNetwork } from "../config/solana-network.js";

export type TransferRequest = {
  network: SolanaNetwork;
  tokenMint: string;
  sourceWalletAddress: string;
  destinationWalletAddress: string;
  amountAtomic: bigint;
};
export type PreparedTransfer = TransferRequest & {
  signature: string;
  signedTransaction: string;
  recentBlockhash: string;
  lastValidBlockHeight: bigint;
  sourceTokenAccountAddress: string;
  destinationTokenAccountAddress: string;
  instructionIndex: number;
};
export type TransferStatus =
  | { status: "FINALIZED"; slot: bigint; finalizedAt: Date }
  | { status: "FAILED"; failureCode: "ONCHAIN_ERROR" }
  | {
      status: "EXPIRED";
      historicalSearch: true;
      signatureAbsent: true;
      finalizedBlockHeight: bigint;
    }
  | { status: "PENDING" | "UNKNOWN" };
export interface PaymentGateway {
  // Preparation signs only. Every network operation must honor signal and finish
  // before returning; the worker never abandons a still-running Promise.
  prepareTransfer(
    input: TransferRequest,
    signer: ServerSigner,
    signal: AbortSignal,
  ): Promise<PreparedTransfer>;
  broadcast(attempt: BlockchainTransaction, signal: AbortSignal): Promise<void>;
  getTransferStatus(attempt: BlockchainTransaction, signal: AbortSignal): Promise<TransferStatus>;
}
