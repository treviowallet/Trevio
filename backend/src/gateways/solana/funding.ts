import type { Environment } from "../../config/env.js";
import type { PaymentGateway } from "../payments.js";
import type { FundingSignerSource } from "../../modules/treasuries/signers.js";
import { ApiError } from "../../plugins/errors.js";
import { createSolanaPaymentGateway } from "./payments.js";
import { createSolanaContext, type SolanaContext } from "./rpc.js";

export type SandboxFundingGateway = PaymentGateway;

export function createSolanaFundingGateway(
  env: Environment,
  source: FundingSignerSource,
  context: SolanaContext = createSolanaContext(env),
): SandboxFundingGateway {
  const payments = createSolanaPaymentGateway(env, context);
  return {
    async prepareTransfer(input, signer, signal) {
      signal.throwIfAborted();
      if (env.SOLANA_NETWORK !== "devnet" || env.PIX_MODE !== "sandbox")
        throw new ApiError(503, "SANDBOX_DISABLED", "Sandbox funding is disabled");
      const configured = await source.load(env.SANDBOX_FUNDING_SIGNER_REFERENCE);
      if (
        !configured ||
        configured.walletAddress !== signer.address ||
        input.sourceWalletAddress !== configured.walletAddress ||
        input.destinationWalletAddress === configured.walletAddress
      )
        throw new ApiError(503, "FUNDING_SIGNER_UNAVAILABLE", "Sandbox funding signer unavailable");
      // Uses the funding authority and fee payer; never resolves a recipient's key.
      return payments.prepareTransfer(input, signer, signal);
    },
    async broadcast(attempt, signal) {
      if (env.SOLANA_NETWORK !== "devnet" || env.PIX_MODE !== "sandbox")
        throw new ApiError(503, "SANDBOX_DISABLED", "Sandbox funding is disabled");
      return payments.broadcast(attempt, signal);
    },
    getTransferStatus: payments.getTransferStatus,
  };
}
