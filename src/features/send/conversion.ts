import type { ImageSource } from 'expo-image';

import { getAccount, type AccountCurrency } from '@/features/accounts/currencies';
import { BRL_FLAG, getDepositAsset, type DepositAssetId } from '@/features/deposit/assets';
import { brlToAssetCents, centsToDecimal } from '@/features/deposit/math';
import { decimalToCents } from '@/lib/money/cents';
import { formatBRL, formatToken } from '@/lib/money/format';

/** What actually moves: the account's token, and what the recipient gets. */
export type SendToken = 'USDT' | 'EURC' | 'BRL';

export const TOKEN_OF_ACCOUNT: Record<AccountCurrency, SendToken> = {
  USD: 'USDT',
  EUR: 'EURC',
  BRL: 'BRL',
};

/** ISO currency used to format an amount of each token on screen. */
export const DISPLAY_CURRENCY: Record<SendToken, string> = {
  USDT: 'USD',
  EURC: 'EUR',
  BRL: 'BRL',
};

export type SendPair = {
  from: SendToken;
  to: SendToken;
  /** Live quote needed to convert (BRL per unit of this asset), if any. */
  quoteAsset: DepositAssetId | null;
};

/**
 * Pix pays out in reais; a wallet receives the same stablecoin (a real
 * account buys USDT first).
 */
export function pairFor(source: AccountCurrency, toWallet: boolean): SendPair {
  const from = TOKEN_OF_ACCOUNT[source];
  const to: SendToken = toWallet ? (from === 'BRL' ? 'USDT' : from) : 'BRL';
  const quoteAsset: DepositAssetId | null =
    from === to ? null : from === 'BRL' ? (to as DepositAssetId) : (from as DepositAssetId);
  return { from, to, quoteAsset };
}

const RATE_SCALE = 1_000_000;

/**
 * What the recipient gets for `cents` of the source token, rounding down (the
 * recipient never gets more than was paid for). `rateMicros` = BRL per unit.
 */
export function receiveCentsFor(pair: SendPair, cents: number, rateMicros: number): number {
  if (pair.from === pair.to) return cents;
  if (rateMicros <= 0) return 0;
  if (pair.to === 'BRL') return Math.floor((cents * rateMicros) / RATE_SCALE);
  return brlToAssetCents(cents, rateMicros);
}

export function flagOfToken(token: SendToken): ImageSource {
  if (token === 'BRL') return BRL_FLAG;
  return getDepositAsset(token).flag;
}

export function flagOfAccount(source: AccountCurrency): ImageSource {
  return getAccount(source).flag;
}

export function balanceCents(balance: string | undefined): number {
  return balance === undefined ? 0 : decimalToCents(balance);
}

/** "1.193,25 USDT" · "R$ 6.000,00 BRL" (Figma writes reais with the code too). */
export function formatSendAmount(cents: number, token: SendToken): string {
  const value = centsToDecimal(cents);
  return token === 'BRL' ? `${formatBRL(value)} BRL` : formatToken(value, token);
}
