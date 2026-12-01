import { formatBRL, formatToken } from '@/lib/money/format';

import { centsToDecimal, rateToMicros } from './math';

/** "5.929800" → "R$ 5,93" (display only; calculations use the full rate). */
export function formatRate(rate: string): string {
  return formatBRL(centsToDecimal(Math.round(rateToMicros(rate) / 10_000)));
}

export function formatPay(cents: number): string {
  return formatBRL(centsToDecimal(cents));
}

export function formatReceive(cents: number, ticker: string): string {
  return formatToken(centsToDecimal(cents), ticker);
}
