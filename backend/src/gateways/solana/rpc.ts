import { address, createSolanaRpc, type Address } from "@solana/kit";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import {
  AccountState,
  TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
  getMintDecoder,
  getMintSize,
  getTokenDecoder,
  getTokenSize,
} from "@solana-program/token";
import type { Environment } from "../../config/env.js";
import { SOLANA_NETWORKS, matchesNativeUsdc } from "../../config/solana-network.js";
import { ApiError } from "../../plugins/errors.js";
import { MAX_ATOMIC } from "../../utils/money.js";

// Full genesis hash, not the shortened CAIP-2 identifier or a hostname substring.
// https://github.com/solana-labs/solana/blob/master/sdk/src/genesis_config.rs
export const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export type SolanaRpc = ReturnType<typeof createSolanaRpc>;
export type TokenWallet = {
  walletAddress: Address;
  tokenAccountAddress: Address;
  exists: boolean;
  amountAtomic: bigint;
  slot: bigint;
};
const invalidMint = () => new ApiError(502, "INVALID_USDC_MINT", "USDC mint verification failed");
const invalidAccount = () =>
  new ApiError(502, "INVALID_TOKEN_ACCOUNT", "USDC token account verification failed");

function accountBytes(data: readonly [string, string], size: number): Buffer {
  if (
    data[1] !== "base64" ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data[0])
  )
    throw new Error("Invalid account encoding");
  const bytes = Buffer.from(data[0], "base64");
  if (bytes.length !== size || bytes.toString("base64") !== data[0])
    throw new Error("Invalid account size");
  return bytes;
}
function validSlot(slot: bigint) {
  if (typeof slot !== "bigint" || slot < 0n || slot > MAX_ATOMIC)
    throw new ApiError(502, "INVALID_RPC_RESPONSE", "Invalid Solana response");
  return slot;
}

export function createSolanaContext(env: Environment, dependencies: { rpc?: SolanaRpc } = {}) {
  const rpc = dependencies.rpc ?? createSolanaRpc(env.SOLANA_RPC_URL);
  const mint = address(env.USDC_MINT);

  async function operation<T>(
    work: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), env.SOLANA_RPC_TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
      combined.throwIfAborted();
      const result = await work(combined);
      combined.throwIfAborted();
      return result;
    } catch (error) {
      if (combined.aborted)
        throw new ApiError(504, "SOLANA_RPC_TIMEOUT", "Solana operation timed out");
      if (error instanceof ApiError) throw error;
      throw new ApiError(502, "SOLANA_RPC_UNAVAILABLE", "Solana service is unavailable");
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyEnvironment(signal: AbortSignal) {
    if (!matchesNativeUsdc(env.SOLANA_NETWORK, env.USDC_MINT)) throw invalidMint();
    const genesis = await rpc.getGenesisHash().send({ abortSignal: signal });
    if (genesis !== SOLANA_NETWORKS[env.SOLANA_NETWORK].genesis)
      throw new ApiError(
        502,
        "SOLANA_NETWORK_MISMATCH",
        "Solana cluster does not match configuration",
      );
    const response = await rpc
      .getAccountInfo(mint, { encoding: "base64", commitment: "finalized" })
      .send({ abortSignal: signal });
    validSlot(response.context.slot);
    if (
      !response.value ||
      response.value.owner !== TOKEN_PROGRAM_ADDRESS ||
      response.value.executable
    )
      throw invalidMint();
    try {
      const decoded = getMintDecoder().decode(accountBytes(response.value.data, getMintSize()));
      if (!decoded.isInitialized || decoded.decimals !== 6) throw new Error();
    } catch {
      throw invalidMint();
    }
    return response.context.slot;
  }

  async function tokenAddress(walletAddress: string) {
    const wallet = address(walletAddress);
    const [ata] = await findAssociatedTokenPda({
      owner: wallet,
      mint,
      tokenProgram: TOKEN_PROGRAM_ADDRESS,
    });
    return { wallet, ata };
  }
  async function tokenWallet(
    walletAddress: string,
    signal: AbortSignal,
    minContextSlot?: bigint,
  ): Promise<TokenWallet> {
    const { wallet, ata } = await tokenAddress(walletAddress);
    const response = await rpc
      .getAccountInfo(ata, {
        encoding: "base64",
        commitment: "finalized",
        ...(minContextSlot === undefined ? {} : { minContextSlot }),
      })
      .send({ abortSignal: signal });
    const slot = validSlot(response.context.slot);
    if (minContextSlot !== undefined && slot < minContextSlot)
      throw new ApiError(502, "INVALID_RPC_RESPONSE", "Solana account response is stale");
    if (!response.value)
      return {
        walletAddress: wallet,
        tokenAccountAddress: ata,
        exists: false,
        amountAtomic: 0n,
        slot,
      };
    if (response.value.owner !== TOKEN_PROGRAM_ADDRESS || response.value.executable)
      throw invalidAccount();
    try {
      const decoded = getTokenDecoder().decode(accountBytes(response.value.data, getTokenSize()));
      if (
        decoded.mint !== mint ||
        decoded.owner !== wallet ||
        decoded.state !== AccountState.Initialized ||
        decoded.amount < 0n ||
        decoded.amount > MAX_ATOMIC
      )
        throw new Error();
      return {
        walletAddress: wallet,
        tokenAccountAddress: ata,
        exists: true,
        amountAtomic: decoded.amount,
        slot,
      };
    } catch {
      throw invalidAccount();
    }
  }

  async function feePayer(
    walletAddress: string,
    feeLamports: bigint,
    missingTokenAccounts: number,
    signal: AbortSignal,
  ) {
    if (
      typeof feeLamports !== "bigint" ||
      feeLamports <= 0n ||
      !Number.isInteger(missingTokenAccounts) ||
      missingTokenAccounts < 0 ||
      missingTokenAccounts > 2
    )
      throw new ApiError(502, "INVALID_NETWORK_FEE", "Invalid Solana fee estimate");
    const wallet = address(walletAddress);
    const response = await rpc
      .getAccountInfo(wallet, { encoding: "base64", commitment: "finalized" })
      .send({ abortSignal: signal });
    validSlot(response.context.slot);
    if (
      response.value &&
      (response.value.owner !== SYSTEM_PROGRAM_ADDRESS ||
        response.value.executable ||
        response.value.data[0] !== "")
    )
      throw new ApiError(502, "INVALID_FEE_PAYER", "Invalid Solana fee payer");
    const lamports = response.value?.lamports ?? 0n;
    const rent = missingTokenAccounts
      ? await rpc
          .getMinimumBalanceForRentExemption(BigInt(getTokenSize()), { commitment: "finalized" })
          .send({ abortSignal: signal })
      : 0n;
    if (
      typeof lamports !== "bigint" ||
      lamports < 0n ||
      typeof rent !== "bigint" ||
      rent < 0n ||
      (missingTokenAccounts > 0 && rent === 0n)
    )
      throw new ApiError(502, "INVALID_RPC_RESPONSE", "Invalid Solana response");
    const requiredFeeLamports = feeLamports + rent * BigInt(missingTokenAccounts);
    if (lamports < requiredFeeLamports)
      throw new ApiError(409, "INSUFFICIENT_SOL", "Fee payer has insufficient SOL");
    return { feePayerAddress: wallet, feePayerLamports: lamports, requiredFeeLamports };
  }

  return {
    rpc,
    mint,
    operation,
    verifyEnvironment,
    tokenWallet,
    tokenAddress,
    feePayer,
    verify: (signal?: AbortSignal) => operation(verifyEnvironment, signal),
    inspectWallet: (walletAddress: string, signal?: AbortSignal) =>
      operation(async (current) => {
        const slot = await verifyEnvironment(current);
        return tokenWallet(walletAddress, current, slot);
      }, signal),
    verifyFeePayer: (
      walletAddress: string,
      feeLamports: bigint,
      missingTokenAccounts: number,
      signal?: AbortSignal,
    ) =>
      operation(async (current) => {
        await verifyEnvironment(current);
        return feePayer(walletAddress, feeLamports, missingTokenAccounts, current);
      }, signal),
  };
}
export type SolanaContext = ReturnType<typeof createSolanaContext>;
