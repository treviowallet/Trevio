/** What a scanned QR code can pay. */
export type ScanTarget =
  | { kind: 'pix'; payload: string }
  | { kind: 'crypto'; address: string }
  | { kind: 'unsupported' };

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TRON_ADDRESS = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;

/**
 * Pix "copia e cola" (EMV BR Code, starts with "000201") or a wallet address,
 * optionally as a URI ("ethereum:0x…", "solana:…?amount=…").
 */
export function classifyScan(raw: string): ScanTarget {
  const data = raw.trim();
  if (data.startsWith('000201') && /br\.gov\.bcb\.pix/i.test(data)) {
    return { kind: 'pix', payload: data };
  }
  const address = data.replace(/^[a-z]+:/i, '').split(/[?@/]/)[0] ?? '';
  if (EVM_ADDRESS.test(address) || TRON_ADDRESS.test(address) || BASE58_ADDRESS.test(address)) {
    return { kind: 'crypto', address };
  }
  return { kind: 'unsupported' };
}
