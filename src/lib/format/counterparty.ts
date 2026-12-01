const EVM_ADDRESS = /^0x[0-9a-fA-F]{10,}$/;
/** Solana (and other base58) addresses: 32–44 chars, no 0/O/I/l. */
const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** True when the counterparty is a raw wallet address, not a name. */
export function isWalletAddress(value: string): boolean {
  return EVM_ADDRESS.test(value) || BASE58_ADDRESS.test(value);
}

/**
 * People and merchants show as-is; raw wallet addresses are shortened the way
 * wallets usually display them: "0x8a12b4c…d45f" → "0x8a12b...d45f",
 * "7xKXtg2C…gAsU" → "7xKXtg...gAsU".
 */
export function formatCounterparty(name: string): string {
  if (EVM_ADDRESS.test(name)) return `${name.slice(0, 7)}...${name.slice(-4)}`;
  if (BASE58_ADDRESS.test(name)) return `${name.slice(0, 6)}...${name.slice(-4)}`;
  return name;
}
