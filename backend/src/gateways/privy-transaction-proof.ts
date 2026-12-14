import {
  address,
  getCompiledTransactionMessageDecoder,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  getTransactionEncoder,
  verifySignature,
} from "@solana/kit";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import type { ServerSigner } from "../modules/treasuries/signers.js";
import { ApiError } from "../plugins/errors.js";
import { proofAuthorizationSignature } from "./privy-proof-signing.js";
import { proofResourceId } from "./privy-wallet-proof.js";

const unavailable = () =>
  new ApiError(502, "PRIVY_PROOF_SIGNING_FAILED", "Transaction proof signing was not verified");

// Isolated Devnet proof, deliberately not wired into the Treasury resolver or worker.
// Its sole remote method is signTransaction: never signAndSendTransaction/sendTransaction.
export function createPrivyTransactionProofSigner(
  env: Environment,
  wallet: { id: string; address: string },
  authorizationKey: string,
  transport: typeof fetch = fetch,
): ServerSigner {
  if (
    env.NODE_ENV === "production" ||
    env.SOLANA_NETWORK !== "devnet" ||
    !env.PRIVY_APP_ID ||
    !env.PRIVY_APP_SECRET ||
    !proofResourceId.safeParse(wallet.id).success
  )
    throw unavailable();
  const signerAddress = address(wallet.address);
  return {
    address: signerAddress,
    async signMessages() {
      throw unavailable();
    },
    async signTransactions(transactions, config) {
      const signatures = [];
      try {
        for (const transaction of transactions) {
          config?.abortSignal?.throwIfAborted();
          const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
          if (
            message.version !== 0 ||
            message.header.numSignerAccounts !== 1 ||
            message.staticAccounts[0] !== signerAddress ||
            message.addressTableLookups?.length ||
            Object.keys(transaction.signatures).length !== 1 ||
            !Object.hasOwn(transaction.signatures, signerAddress) ||
            transaction.signatures[signerAddress] !== null
          )
            throw unavailable();
          const wire = getTransactionEncoder().encode(transaction);
          if (wire.length > 1232) throw unavailable();
          const body = {
            method: "signTransaction",
            params: { transaction: Buffer.from(wire).toString("base64"), encoding: "base64" },
          };
          const url = `https://api.privy.io/v1/wallets/${wallet.id}/rpc`;
          const expiry = String(Date.now() + 30000);
          const timeout = AbortSignal.timeout(env.PRIVY_REQUEST_TIMEOUT_MS);
          const signal = config?.abortSignal
            ? AbortSignal.any([config.abortSignal, timeout])
            : timeout;
          const response = await transport(url, {
            method: "POST",
            redirect: "error",
            signal,
            headers: {
              Authorization: `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString("base64")}`,
              "privy-app-id": env.PRIVY_APP_ID!,
              "Content-Type": "application/json",
              "privy-request-expiry": expiry,
              "privy-authorization-signature": proofAuthorizationSignature(
                env.PRIVY_APP_ID!,
                authorizationKey,
                "POST",
                url,
                body,
                expiry,
              ),
            },
            body: JSON.stringify(body),
          });
          if (!response.ok) {
            await response.body?.cancel();
            throw unavailable();
          }
          const result = z
            .object({
              method: z.literal("signTransaction"),
              data: z.object({
                signed_transaction: z.string().max(1644),
                encoding: z.literal("base64"),
              }),
            })
            .parse(await response.json());
          signal.throwIfAborted();
          const bytes = Buffer.from(result.data.signed_transaction, "base64");
          if (bytes.length > 1232 || bytes.toString("base64") !== result.data.signed_transaction)
            throw unavailable();
          const signed = getTransactionDecoder().decode(bytes);
          if (
            !Buffer.from(getTransactionEncoder().encode(signed)).equals(bytes) ||
            !Buffer.from(signed.messageBytes).equals(Buffer.from(transaction.messageBytes)) ||
            Object.keys(signed.signatures).length !== 1
          )
            throw unavailable();
          const signature = signed.signatures[signerAddress];
          if (
            !signature ||
            !(await verifySignature(
              await getPublicKeyFromAddress(signerAddress),
              signature,
              transaction.messageBytes,
            ))
          )
            throw unavailable();
          signal.throwIfAborted();
          signatures.push(Object.freeze({ [signerAddress]: signature }));
        }
        return signatures;
      } catch {
        throw unavailable();
      }
    },
  };
}
