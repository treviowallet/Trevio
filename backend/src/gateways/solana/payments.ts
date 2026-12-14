import {
  signature,
  blockhash,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64Decoder,
  getBase64EncodedWireTransaction,
  getCompiledTransactionMessageDecoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  getPublicKeyFromAddress,
  verifySignature,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type TransactionMessageBytesBase64,
} from "@solana/kit";
import {
  ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
  TOKEN_PROGRAM_ADDRESS,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  getTransferCheckedInstructionDataDecoder,
} from "@solana-program/token";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import type { Environment } from "../../config/env.js";
import type { BlockchainTransaction } from "../../generated/prisma/client.js";
import type {
  PaymentGateway,
  PreparedTransfer,
  TransferRequest,
  TransferStatus,
} from "../payments.js";
import type { ServerSigner } from "../../modules/treasuries/signers.js";
import { ApiError } from "../../plugins/errors.js";
import { MAX_ATOMIC } from "../../utils/money.js";
import { createSolanaContext, type SolanaContext } from "./rpc.js";

const invalid = () => new ApiError(502, "INVALID_PREPARED_TRANSFER", "Invalid prepared transfer");
function validNumber(value: bigint) {
  if (typeof value !== "bigint" || value < 0n || value > MAX_ATOMIC) throw invalid();
  return value;
}

export function createSolanaPaymentGateway(
  env: Environment,
  context: SolanaContext = createSolanaContext(env),
) {
  async function prepareTransfer(
    input: TransferRequest,
    signer: ServerSigner,
    signal: AbortSignal,
  ): Promise<PreparedTransfer> {
    return context.operation(async (current) => {
      if (
        input.network !== env.SOLANA_NETWORK ||
        input.tokenMint !== context.mint ||
        input.sourceWalletAddress !== signer.address ||
        input.destinationWalletAddress === signer.address ||
        typeof input.amountAtomic !== "bigint" ||
        input.amountAtomic <= 0n ||
        input.amountAtomic > MAX_ATOMIC
      )
        throw invalid();
      const mintSlot = await context.verifyEnvironment(current);
      const source = await context.tokenWallet(input.sourceWalletAddress, current, mintSlot);
      if (!source.exists || source.amountAtomic < input.amountAtomic)
        throw new ApiError(409, "INSUFFICIENT_USDC", "Source has insufficient USDC");
      const destination = await context.tokenWallet(
        input.destinationWalletAddress,
        current,
        source.slot,
      );
      const latest = await context.rpc
        .getLatestBlockhash({ commitment: "finalized", minContextSlot: destination.slot })
        .send({ abortSignal: current });
      validNumber(latest.value.lastValidBlockHeight);
      const creation = getCreateAssociatedTokenIdempotentInstruction({
        payer: signer,
        ata: destination.tokenAccountAddress,
        owner: destination.walletAddress,
        mint: context.mint,
      });
      const transfer = getTransferCheckedInstruction({
        source: source.tokenAccountAddress,
        mint: context.mint,
        destination: destination.tokenAccountAddress,
        authority: signer,
        amount: input.amountAtomic,
        decimals: 6,
      });
      const instructions = destination.exists ? [transfer] : [creation, transfer];
      const message = pipe(
        createTransactionMessage({ version: 0 }),
        (message) => setTransactionMessageFeePayerSigner(signer, message),
        (message) => setTransactionMessageLifetimeUsingBlockhash(latest.value, message),
        (message) => appendTransactionMessageInstructions(instructions, message),
      );
      const encodedMessage = getBase64Decoder().decode(
        compileTransaction(message).messageBytes,
      ) as TransactionMessageBytesBase64;
      const estimate = await context.rpc
        .getFeeForMessage(encodedMessage, {
          commitment: "finalized",
          minContextSlot: destination.slot,
        })
        .send({ abortSignal: current });
      if (estimate.value === null)
        throw new ApiError(502, "INVALID_NETWORK_FEE", "Solana fee could not be estimated");
      await context.feePayer(signer.address, estimate.value, destination.exists ? 0 : 1, current);
      const signed = await signTransactionMessageWithSigners(message, { abortSignal: current });
      current.throwIfAborted();
      return {
        ...input,
        signature: getSignatureFromTransaction(signed),
        signedTransaction: getBase64EncodedWireTransaction(signed),
        recentBlockhash: latest.value.blockhash,
        lastValidBlockHeight: latest.value.lastValidBlockHeight,
        sourceTokenAccountAddress: source.tokenAccountAddress,
        destinationTokenAccountAddress: destination.tokenAccountAddress,
        instructionIndex: instructions.length - 1,
      };
    }, signal);
  }

  // Validate the persisted bytes against their server-owned financial metadata.
  // Retransmission never rebuilds a message or obtains a new signer/blockhash.
  async function validateAttempt(attempt: BlockchainTransaction) {
    try {
      if (
        attempt.network !== env.SOLANA_NETWORK ||
        attempt.tokenMint !== context.mint ||
        !attempt.signedTransaction ||
        !attempt.recentBlockhash ||
        attempt.lastValidBlockHeight === null ||
        !attempt.sourceWalletAddress ||
        !attempt.destinationWalletAddress ||
        !attempt.sourceTokenAccountAddress ||
        !attempt.destinationTokenAccountAddress ||
        attempt.amountAtomic <= 0n ||
        attempt.amountAtomic > MAX_ATOMIC
      )
        throw invalid();
      validNumber(attempt.lastValidBlockHeight);
      const bytes = Buffer.from(attempt.signedTransaction, "base64");
      if (bytes.length > 1232 || bytes.toString("base64") !== attempt.signedTransaction)
        throw invalid();
      const transaction = getTransactionDecoder().decode(bytes);
      const message = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
      if (
        message.version !== 0 ||
        (message.addressTableLookups?.length ?? 0) !== 0 ||
        message.staticAccounts[0] !== attempt.sourceWalletAddress ||
        message.header.numSignerAccounts !== 1 ||
        message.lifetimeToken !== attempt.recentBlockhash ||
        getSignatureFromTransaction(transaction) !== attempt.signature
      )
        throw invalid();
      const source = await context.tokenAddress(attempt.sourceWalletAddress);
      const destination = await context.tokenAddress(attempt.destinationWalletAddress);
      if (
        source.wallet === destination.wallet ||
        source.ata !== attempt.sourceTokenAccountAddress ||
        destination.ata !== attempt.destinationTokenAccountAddress
      )
        throw invalid();
      const index = attempt.instructionIndex;
      if ((index !== 0 && index !== 1) || message.instructions.length !== index + 1)
        throw invalid();
      const instruction = message.instructions[index];
      const accounts = instruction.accountIndices?.map((i) => message.staticAccounts[i]);
      if (
        message.staticAccounts[instruction.programAddressIndex] !== TOKEN_PROGRAM_ADDRESS ||
        !instruction.data ||
        instruction.data.length !== 10 ||
        accounts?.join(",") !== [source.ata, context.mint, destination.ata, source.wallet].join(",")
      )
        throw invalid();
      const data = getTransferCheckedInstructionDataDecoder().decode(instruction.data);
      if (data.discriminator !== 12 || data.decimals !== 6 || data.amount !== attempt.amountAtomic)
        throw invalid();
      if (index === 1) {
        const creation = message.instructions[0];
        const expectedAccounts = [
          source.wallet,
          destination.ata,
          destination.wallet,
          context.mint,
          SYSTEM_PROGRAM_ADDRESS,
          TOKEN_PROGRAM_ADDRESS,
        ];
        if (
          message.staticAccounts[creation.programAddressIndex] !==
            ASSOCIATED_TOKEN_PROGRAM_ADDRESS ||
          creation.data?.length !== 1 ||
          creation.data[0] !== 1 ||
          creation.accountIndices?.map((i) => message.staticAccounts[i]).join(",") !==
            expectedAccounts.join(",")
        )
          throw invalid();
      }
      const signed = transaction.signatures[source.wallet];
      if (
        !signed ||
        !(await verifySignature(
          await getPublicKeyFromAddress(source.wallet),
          signed,
          transaction.messageBytes,
        ))
      )
        throw invalid();
      const encoded = getBase64EncodedWireTransaction(transaction);
      if (encoded !== attempt.signedTransaction) throw invalid();
      return encoded;
    } catch {
      throw invalid();
    }
  }

  async function broadcast(attempt: BlockchainTransaction, signal: AbortSignal) {
    return context.operation(async (current) => {
      const encoded = await validateAttempt(attempt);
      await context.verifyEnvironment(current);
      const returned = await context.rpc
        .sendTransaction(encoded, {
          encoding: "base64",
          skipPreflight: false,
          preflightCommitment: "finalized",
          maxRetries: 0n,
        })
        .send({ abortSignal: current });
      if (returned !== attempt.signature) throw invalid();
    }, signal);
  }

  async function getTransferStatus(
    attempt: BlockchainTransaction,
    signal: AbortSignal,
  ): Promise<TransferStatus> {
    try {
      return await context.operation(async (current): Promise<TransferStatus> => {
        await validateAttempt(attempt);
        const mintSlot = await context.verifyEnvironment(current);
        const transactionSignature = signature(attempt.signature);
        const history = await context.rpc
          .getSignatureStatuses([transactionSignature], { searchTransactionHistory: true })
          .send({ abortSignal: current });
        validNumber(history.context.slot);
        if (history.context.slot < mintSlot || history.value.length !== 1)
          return { status: "UNKNOWN" };
        const found = history.value[0];
        if (found) {
          validNumber(found.slot);
          if (found.confirmationStatus !== "finalized") return { status: "PENDING" };
          if (found.err !== null) return { status: "FAILED", failureCode: "ONCHAIN_ERROR" };
          const time = await context.rpc.getBlockTime(found.slot).send({ abortSignal: current });
          if (time === null || time < 0n || time > 8640000000000n) return { status: "UNKNOWN" };
          return {
            status: "FINALIZED",
            slot: found.slot,
            finalizedAt: new Date(Number(time) * 1000),
          };
        }
        const finalizedBlockHeight = validNumber(
          await context.rpc
            // Signature statuses has no commitment selector. Its context can be
            // ahead of the finalized bank, so it cannot fence a finalized query.
            .getBlockHeight({ commitment: "finalized", minContextSlot: mintSlot })
            .send({ abortSignal: current }),
        );
        const validity = await context.rpc
          .isBlockhashValid(blockhash(attempt.recentBlockhash!), {
            commitment: "finalized",
            minContextSlot: mintSlot,
          })
          .send({ abortSignal: current });
        if (validity.context.slot < mintSlot) return { status: "UNKNOWN" };
        if (validity.value && finalizedBlockHeight <= attempt.lastValidBlockHeight!)
          return { status: "PENDING" };
        if (validity.value || finalizedBlockHeight <= attempt.lastValidBlockHeight!)
          return { status: "UNKNOWN" };
        // A pruned RPC cannot prove nonexecution from a missing signature. Only
        // accept absence when the node reports complete local history from genesis.
        const first = await context.rpc.getFirstAvailableBlock().send({ abortSignal: current });
        const minimum = await context.rpc.minimumLedgerSlot().send({ abortSignal: current });
        if (first !== 0n || minimum !== 0n) return { status: "UNKNOWN" };
        const transaction = await context.rpc
          .getTransaction(transactionSignature, {
            commitment: "finalized",
            encoding: "base64",
            maxSupportedTransactionVersion: 0,
          })
          .send({ abortSignal: current });
        if (transaction !== null) return { status: "UNKNOWN" };
        const finalHistory = await context.rpc
          .getSignatureStatuses([transactionSignature], { searchTransactionHistory: true })
          .send({ abortSignal: current });
        if (
          finalHistory.context.slot < validity.context.slot ||
          finalHistory.value.length !== 1 ||
          finalHistory.value[0] !== null
        )
          return { status: "UNKNOWN" };
        return {
          status: "EXPIRED",
          historicalSearch: true,
          signatureAbsent: true,
          finalizedBlockHeight,
        };
      }, signal);
    } catch {
      return { status: "UNKNOWN" };
    }
  }

  return {
    prepareTransfer,
    broadcast,
    getTransferStatus,
    getUsdcBalance: (walletAddress: string, signal?: AbortSignal, minContextSlot?: bigint) =>
      context.operation(async (current) => {
        const mintSlot = await context.verifyEnvironment(current);
        const floor =
          minContextSlot !== undefined && minContextSlot > mintSlot ? minContextSlot : mintSlot;
        const wallet = await context.tokenWallet(walletAddress, current, floor);
        return { ...wallet, commitment: "finalized" as const, observedAt: new Date() };
      }, signal),
  } satisfies PaymentGateway & {
    getUsdcBalance(walletAddress: string, signal?: AbortSignal): Promise<unknown>;
  };
}
export type SolanaPaymentGateway = ReturnType<typeof createSolanaPaymentGateway>;
