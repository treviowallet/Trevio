import { z } from "zod";

export const MAX_ATOMIC = 9_223_372_036_854_775_807n;
export class MoneyError extends Error {
  constructor() {
    super("Invalid decimal amount or unsupported precision/range");
  }
}

export function atomicInRange(value: bigint, allowZero = true): bigint {
  if (value < 0n || value > MAX_ATOMIC || (!allowZero && value === 0n)) throw new MoneyError();
  return value;
}

function parseDecimal(value: unknown, decimals: number, allowZero: boolean): bigint {
  if (typeof value !== "string" || value.length > 32 || !/^(0|[1-9]\d*)(\.\d+)?$/.test(value))
    throw new MoneyError();
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) throw new MoneyError();
  return atomicInRange(
    BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0")),
    allowZero,
  );
}

export function parseUsdc(value: unknown, allowZero = false): bigint {
  return parseDecimal(value, 6, allowZero);
}
export function parseBrl(value: unknown, allowZero = false): bigint {
  return parseDecimal(value, 2, allowZero);
}

function formatDecimal(value: bigint, decimals: number, databaseRange = true): string {
  if (databaseRange) atomicInRange(value);
  else if (value < 0n) throw new MoneyError();
  const scale = 10n ** BigInt(decimals);
  return `${value / scale}.${(value % scale).toString().padStart(decimals, "0")}`;
}
export function formatUsdc(value: bigint): string {
  return formatDecimal(value, 6);
}
// A sum across rows/employees can exceed a single PostgreSQL BIGINT column.
// Input/storage amounts still use atomicInRange; aggregates retain exact bigint precision.
export function formatUsdcTotal(value: bigint): string {
  return formatDecimal(value, 6, false);
}
export function formatBrl(value: bigint): string {
  return formatDecimal(value, 2);
}

function amountSchema(parser: (value: unknown, allowZero: boolean) => bigint, allowZero: boolean) {
  return z.string().superRefine((value, ctx) => {
    try {
      parser(value, allowZero);
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid decimal amount" });
    }
  });
}
export const usdcAmountSchema = amountSchema(parseUsdc, false);
export const usdcLimitSchema = amountSchema(parseUsdc, true);
export const brlAmountSchema = amountSchema(parseBrl, false);
export const brlFeeSchema = amountSchema(parseBrl, true);

export function decimalRate(value: string): { numerator: bigint; denominator: bigint } {
  if (!/^(0|[1-9]\d*)(\.\d{1,8})?$/.test(value) || value.replace(".", "").length > 20)
    throw new MoneyError();
  const [whole, fraction = ""] = value.split(".");
  if (whole.length > 12) throw new MoneyError(); // PostgreSQL DECIMAL(20,8).
  const numerator = BigInt(whole + fraction);
  if (numerator === 0n) throw new MoneyError();
  return { numerator, denominator: 10n ** BigInt(fraction.length) };
}

export function quoteUsdc(
  fiatCents: bigint,
  networkFeeCents: bigint,
  serviceFeeCents: bigint,
  rate: string,
): bigint {
  atomicInRange(fiatCents, false);
  atomicInRange(networkFeeCents);
  atomicInRange(serviceFeeCents);
  const net = fiatCents - networkFeeCents - serviceFeeCents;
  if (net <= 0n) throw new MoneyError();
  const { numerator, denominator } = decimalRate(rate);
  return atomicInRange((net * 1_000_000n * denominator) / (100n * numerator), false);
}
