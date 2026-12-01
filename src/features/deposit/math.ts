/**
 * Integer-only money math for the amount screen. Amounts are held as integer
 * CENTS (2 decimals for both BRL and the received stablecoin, matching the
 * UI); rates are integer MICROS (6 decimals). No floats touch a money value.
 */

const RATE_SCALE = 1_000_000;

/** "5.028284" → 5028284 */
export function rateToMicros(rate: string): number {
  const [int = '0', frac = ''] = rate.split('.');
  return Number(int) * RATE_SCALE + Number(frac.padEnd(6, '0').slice(0, 6));
}

/** BRL cents → asset cents, rounding down (the user never receives more than paid for). */
export function brlToAssetCents(brlCents: number, rateMicros: number): number {
  if (rateMicros <= 0) return 0;
  return Math.floor((brlCents * RATE_SCALE) / rateMicros);
}

/** Asset cents → BRL cents, rounding up (the user always pays enough for the amount asked). */
export function assetToBrlCents(assetCents: number, rateMicros: number): number {
  return Math.ceil((assetCents * rateMicros) / RATE_SCALE);
}

/** 600000 → "6000.00" (decimal string for formatters / API) */
export function centsToDecimal(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Typing keeps an ATM-style buffer: each digit shifts in from the right. */
export function appendDigit(cents: number, digit: string, maxCents: number): number {
  const next = cents * 10 + Number(digit);
  return next > maxCents ? cents : next;
}

export function removeDigit(cents: number): number {
  return Math.floor(cents / 10);
}
