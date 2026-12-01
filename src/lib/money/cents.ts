/**
 * Exact 2-decimal arithmetic on money strings, via integer cents — no floats.
 * ("1234.5" → 123450; 123450 → "1234.50")
 */
export function decimalToCents(amount: string): number {
  const [int = '0', frac = ''] = amount.trim().replace(/^\+/, '').split('.');
  const negative = int.startsWith('-');
  const cents = Math.abs(Number(int)) * 100 + Number(frac.padEnd(2, '0').slice(0, 2));
  return negative ? -cents : cents;
}

export function centsToAmount(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function addAmounts(a: string, b: string): string {
  return centsToAmount(decimalToCents(a) + decimalToCents(b));
}
