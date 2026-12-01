/**
 * Money is carried as decimal STRINGS ("6000.00", "1193.25") end to end and
 * only turned into numbers for display formatting. Never do arithmetic on
 * floats for balances — that belongs to the backend (or a decimal library).
 */

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const decimal2 = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "1234.5" → "R$ 1.234,50" (regular space instead of NBSP for consistent layout). */
export function formatBRL(amount: string): string {
  return brl.format(Number(amount)).replace(/ /g, ' ');
}

/** ("1193.25", "$") → "$ 1.193,25" */
export function formatWithSign(amount: string, sign: string): string {
  return `${sign} ${decimal2.format(Number(amount))}`;
}

/** "36.67" → "36,67 USDT" */
export function formatToken(amount: string, symbol: string): string {
  return `${decimal2.format(Number(amount))} ${symbol}`;
}

/** "3.5" → "+3,5%" */
export function formatPercentChange(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
}

export const HIDDEN_AMOUNT = '••••';

const currencyFormatters: Record<string, Intl.NumberFormat> = {};

/** ("1234.5", "USD") → "US$ 1.234,50" · "EUR" → "€ 1.234,50" · "BRL" → "R$ 1.234,50" */
export function formatCurrency(amount: string, currency: string): string {
  currencyFormatters[currency] ??= new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currencyFormatters[currency].format(Number(amount)).replace(/ /g, ' ');
}

/** Currency sign alone, for masked amounts: "US$", "€", "R$". */
export function currencySymbol(currency: string): string {
  return formatCurrency('0', currency).replace(/[\d.,\s]/g, '');
}
