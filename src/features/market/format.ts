/**
 * Display formatting for market data (US dollars, pt-BR). Figma:
 * "US$ 92.400", "US$ 145", "+3,2%". Regular spaces instead of NBSP, as in
 * `@/lib/money/format`, so layouts measure consistently.
 */

const formatters = new Map<string, Intl.NumberFormat>();

function usd(min: number, max: number) {
  const key = `${min}-${max}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: min,
      maximumFractionDigits: max,
    });
    formatters.set(key, f);
  }
  return f;
}

const clean = (s: string) => s.replace(/\s/g, ' ');

export const NO_VALUE = '—';

/** Sub-dollar prices keep 4 significant digits: "US$ 0,9993", "US$ 0,00000192". */
const usdSignificant = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'USD',
  minimumSignificantDigits: 2,
  maximumSignificantDigits: 4,
});

/**
 * List price (Figma rounds big prices: "US$ 92.400"). `precise` keeps cents
 * for the detail screen headline.
 */
export function formatPrice(value: number | null, precise = false): string {
  if (value === null) return NO_VALUE;
  const abs = Math.abs(value);
  if (abs > 0 && abs < 1) return clean(usdSignificant.format(value));
  const digits = abs >= 100 && !precise ? 0 : 2;
  return clean(usd(digits, digits).format(value));
}

const UNITS: [number, string][] = [
  [1e12, 'tri'],
  [1e9, 'bi'],
  [1e6, 'mi'],
  [1e3, 'mil'],
];

/** 964_267_851_980 → "US$ 964,3 bi" */
export function formatCompactUsd(value: number | null): string {
  if (value === null) return NO_VALUE;
  const unit = UNITS.find(([size]) => Math.abs(value) >= size);
  if (!unit) return formatPrice(value);
  const [size, label] = unit;
  const scaled = value / size;
  const digits = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
  return `US$ ${scaled.toLocaleString('pt-BR', { maximumFractionDigits: digits })} ${label}`;
}

/** 19_950_000 → "19,95 mi" (supply counts, no currency). */
export function formatCompactNumber(value: number | null, suffix?: string): string {
  if (value === null) return NO_VALUE;
  const unit = UNITS.find(([size]) => Math.abs(value) >= size);
  const text = unit
    ? `${(value / unit[0]).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ${unit[1]}`
    : value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return suffix ? `${text} ${suffix}` : text;
}

/**
 * 3.2 → "+3,2%" · -0.8 → "-0,8%" (Figma uses a plain hyphen). `unsigned`
 * drops the sign where a triangle already shows the direction.
 */
export function formatChange(value: number | null, unsigned = false): string {
  if (value === null) return NO_VALUE;
  const rounded = Math.round(value * 10) / 10;
  const sign = unsigned ? '' : rounded > 0 ? '+' : rounded < 0 ? '-' : '';
  return `${sign}${Math.abs(rounded).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

/** 56.2 → "56,2%" */
export function formatPercent(value: number | null, digits = 1): string {
  if (value === null) return NO_VALUE;
  return `${value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

/** "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" → "DezX…B263" */
export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export type Trend = 'up' | 'down' | 'flat';

export function trendOf(value: number | null): Trend {
  if (value === null) return 'flat';
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
}

const timeFormat = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/** "12 de mar. de 2024" → "12 mar 2024" */
const tidy = (s: string) => s.replace(/\./g, '').replace(/ de /g, ' ');

/** "14:32" */
export function formatTime(ms: number): string {
  return timeFormat.format(ms);
}

/** Chart cursor label: time within 1 day, date (+ time up to 90 days) beyond. */
export function formatChartDate(ms: number, days: string): string {
  if (days === '1') return timeFormat.format(ms);
  if (days === '365' || days === 'max') return tidy(dayMonthYear.format(ms));
  return `${tidy(dayMonth.format(ms))}, ${timeFormat.format(ms)}`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return NO_VALUE;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? tidy(dayMonthYear.format(ms)) : NO_VALUE;
}
