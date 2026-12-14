import { z } from "zod";

export const solanaNetworkSchema = z.enum(["devnet", "mainnet"]);
export type SolanaNetwork = z.infer<typeof solanaNetworkSchema>;
// Circle canonical native mints; never accept an arbitrary or bridged asset.
// https://developers.circle.com/stablecoins/usdc-contract-addresses
export const DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const MAINNET_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOLANA_NETWORKS = {
  devnet: { mint: DEVNET_USDC_MINT, genesis: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG" },
  mainnet: { mint: MAINNET_USDC_MINT, genesis: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" },
} as const;
export const nativeUsdcSchema = z.enum([DEVNET_USDC_MINT, MAINNET_USDC_MINT]);
export function matchesNativeUsdc(network: SolanaNetwork, mint: string) {
  return SOLANA_NETWORKS[network].mint === mint;
}
