import type { Prisma } from "../generated/prisma/client.js";
import { formatUsdc, formatBrl } from "./money.js";

// A bigint has no implicit unit. Convert money with usdc/brl before snapshotting;
// convert slots/heights explicitly with .toString(). Never Number(bigint).
export const financial = { usdc: formatUsdc, brl: formatBrl };
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export function jsonValue(input: unknown, seen = new Set<object>()): JsonValue {
  if (input === null || typeof input === "boolean" || typeof input === "string") return input;
  if (typeof input === "number" && Number.isFinite(input)) return input;
  if (input instanceof Date) return input.toISOString();
  if (
    typeof input !== "object" ||
    seen.has(input) ||
    (Object.getPrototypeOf(input) !== Object.prototype && !Array.isArray(input))
  ) {
    throw new TypeError("Snapshot requires explicit JSON serialization");
  }
  seen.add(input);
  try {
    if (Array.isArray(input)) return input.map((value) => jsonValue(value, seen));
    return Object.fromEntries(
      Object.entries(input).map(([key, value]) => [key, jsonValue(value, seen)]),
    );
  } finally {
    seen.delete(input);
  }
}

export function jsonObject(input: Record<string, unknown>): Prisma.InputJsonObject {
  return jsonValue(input) as Prisma.InputJsonObject;
}
