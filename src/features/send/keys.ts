import type { CryptoNetwork } from '@/features/wallet/api';

/** What the user typed in "Para quem deseja enviar?". */
export type KeyType = 'phone' | 'cpf' | 'cnpj' | 'email' | 'random' | 'evm' | 'solana' | 'tron';

export const KEY_LABEL: Record<KeyType, string> = {
  phone: 'Número de telefone',
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  random: 'Chave aleatória',
  evm: 'Carteira Base / Ethereum',
  solana: 'Carteira Solana',
  tron: 'Carteira Tron',
};

/** Short name for "Tipo de chave Pix" on the review screen. */
export const KEY_SHORT_LABEL: Record<KeyType, string> = {
  phone: 'Telefone',
  cpf: 'CPF',
  cnpj: 'CNPJ',
  email: 'E-mail',
  random: 'Chave aleatória',
  evm: 'Carteira cripto',
  solana: 'Carteira cripto',
  tron: 'Carteira cripto',
};

export function isWalletKey(type: KeyType): boolean {
  return type === 'evm' || type === 'solana' || type === 'tron';
}

/** Network a wallet key implies (EVM defaults to Base — Trevio's EVM rail). */
export function networkForKey(type: KeyType): CryptoNetwork | null {
  if (type === 'evm') return 'base';
  if (type === 'solana') return 'solana';
  if (type === 'tron') return 'tron';
  return null;
}

const digitsOf = (value: string) => value.replace(/\D/g, '');

function isValidCpf(digits: string): boolean {
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(digits[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

function isValidCnpj(digits: string): boolean {
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(digits[12]) && calc(13) === Number(digits[13]);
}

/**
 * Recognises a Pix key or a stablecoin wallet address. Returns null while the
 * input isn't a complete, valid key yet.
 */
export function detectKey(raw: string): KeyType | null {
  const value = raw.trim();
  if (!value) return null;

  if (/^0x[0-9a-fA-F]{40}$/.test(value)) return 'evm';
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value)) return 'tron';
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return 'solana';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return 'email';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return 'random';

  // Only digits and phone/document punctuation from here on.
  if (!/^[\d\s().+\-/]+$/.test(value)) return null;
  const digits = digitsOf(value);
  if (digits.length === 14 && isValidCnpj(digits)) return 'cnpj';
  if (digits.length === 11 && isValidCpf(digits)) return 'cpf';
  // Brazilian mobile: DDD + 9 + 8 digits (optionally +55 in front).
  const national = digits.length === 13 && digits.startsWith('55') ? digits.slice(2) : digits;
  if (national.length === 11 && national[2] === '9') return 'phone';
  return null;
}

/**
 * Formats digit-only input as the user types: phone "(11) 90000-0000",
 * CPF "123.456.789-09", CNPJ "12.345.678/0001-90". Anything else is left as is.
 */
export function formatKeyInput(raw: string): string {
  if (!/^[\d\s().\-/]*$/.test(raw)) return raw;
  const d = digitsOf(raw).slice(0, 14);
  if (d.length === 11 && isValidCpf(d)) {
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  if (d.length === 14) {
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  return d;
}

/** The key as sent to the API: digits for phone/documents, trimmed otherwise. */
export function normalizeKey(raw: string, type: KeyType): string {
  if (type === 'phone') return `+55${digitsOf(raw).slice(-11)}`;
  if (type === 'cpf' || type === 'cnpj') return digitsOf(raw);
  return raw.trim();
}

/** Reads EMV "ID-length-value" fields ("0014br.gov.bcb.pix0111…"). */
function readTlv(payload: string): Map<string, string> {
  const fields = new Map<string, string>();
  let i = 0;
  while (i + 4 <= payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    if (!Number.isFinite(len)) break;
    fields.set(id, payload.slice(i + 4, i + 4 + len));
    i += 4 + len;
  }
  return fields;
}

/**
 * The Pix key inside a "copia e cola" / QR payload (merchant account field 26,
 * sub-field 01), or null for dynamic charges that only carry a URL.
 */
export function pixKeyFromPayload(payload: string): string | null {
  const account = readTlv(payload).get('26');
  if (!account) return null;
  const sub = readTlv(account);
  if (!/br\.gov\.bcb\.pix/i.test(sub.get('00') ?? '')) return null;
  return sub.get('01') ?? null;
}

/** "CPF" for people (11 digits), "CNPJ" for companies (14), from the masked value. */
export function documentLabel(masked: string): string {
  return masked.replace(/[^\d•*]/g, '').length > 11 ? 'CNPJ' : 'CPF';
}
