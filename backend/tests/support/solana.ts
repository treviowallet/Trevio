import { createSolanaRpcFromTransport, type RpcTransport } from "@solana/kit";
import {
  getMintEncoder,
  getTokenEncoder,
  AccountState,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import { DEVNET_USDC_MINT } from "../../src/config/env.js";
import { DEVNET_GENESIS_HASH } from "../../src/gateways/solana/rpc.js";
import { address } from "@solana/kit";

export function encodedAccount(
  bytes: Uint8Array,
  owner: string = TOKEN_PROGRAM_ADDRESS,
  lamports = 2039280,
) {
  return {
    data: [Buffer.from(bytes).toString("base64"), "base64"],
    owner,
    executable: false,
    lamports,
    space: bytes.length,
  };
}
export function mintAccount(
  changes: Partial<Parameters<ReturnType<typeof getMintEncoder>["encode"]>[0]> = {},
) {
  return encodedAccount(
    Uint8Array.from(
      getMintEncoder().encode({
        mintAuthority: null,
        supply: 1000000000n,
        decimals: 6,
        isInitialized: true,
        freezeAuthority: null,
        ...changes,
      }),
    ),
  );
}
export function tokenAccount(
  owner: string,
  changes: Partial<Parameters<ReturnType<typeof getTokenEncoder>["encode"]>[0]> = {},
) {
  return encodedAccount(
    Uint8Array.from(
      getTokenEncoder().encode({
        mint: address(DEVNET_USDC_MINT),
        owner: address(owner),
        amount: 1000000n,
        delegate: null,
        state: AccountState.Initialized,
        isNative: null,
        delegatedAmount: 0n,
        closeAuthority: null,
        ...changes,
      }),
    ),
  );
}
export type RpcCall = { method: string; params: unknown[]; signal?: AbortSignal };
export function rpcFixture(handler?: (call: RpcCall) => unknown | Promise<unknown>) {
  const calls: RpcCall[] = [];
  const transport: RpcTransport = async <T>({ payload, signal }: Parameters<RpcTransport>[0]) => {
    const request = payload as { method: string; params: unknown[]; id: string };
    const call = { method: request.method, params: request.params, signal };
    calls.push(call);
    const custom = await handler?.(call);
    const result =
      custom === undefined
        ? request.method === "getGenesisHash"
          ? DEVNET_GENESIS_HASH
          : request.method === "getAccountInfo" && request.params[0] === DEVNET_USDC_MINT
            ? { context: { slot: 123 }, value: mintAccount() }
            : request.method === "getMinimumBalanceForRentExemption"
              ? 2039280
              : null
        : custom;
    return { jsonrpc: "2.0", id: request.id, result } as T;
  };
  return { rpc: createSolanaRpcFromTransport(transport), calls };
}
