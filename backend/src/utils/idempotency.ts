import { createHash } from "node:crypto";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";
import type { Transaction } from "../plugins/database.js";
import { ApiError } from "../plugins/errors.js";
import { jsonValue, type JsonValue } from "./json.js";

export const idempotencyKeySchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[\x21-\x7E]+$/);
export type IdempotencyScope = {
  companyId: string;
  actorUserId: string;
  role: "ADMIN" | "EMPLOYEE";
  employeeId?: string;
};
export type IdempotentResult = {
  resourceId?: string;
  responseStatus: number;
  response: Prisma.InputJsonObject;
};

function canonical(value: JsonValue): JsonValue {
  if (typeof value === "string") return value.normalize("NFC");
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}
export function payloadHash(payload: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonical(jsonValue(payload))))
    .digest("hex");
}

export async function idempotent(
  prisma: PrismaClient,
  scope: IdempotencyScope,
  operation: string,
  key: string,
  payload: unknown,
  work: (tx: Transaction) => Promise<IdempotentResult>,
): Promise<IdempotentResult> {
  if (!idempotencyKeySchema.safeParse(key).success)
    throw new ApiError(400, "IDEMPOTENCY_KEY_REQUIRED", "Provide a valid Idempotency-Key");
  if (scope.role === "EMPLOYEE" && !scope.employeeId)
    throw new ApiError(403, "IDEMPOTENCY_ACCESS_DENIED", "Employee identity is required");
  const requestHash = payloadHash(payload);
  const where = { companyId_operation_key: { companyId: scope.companyId, operation, key } };
  const winner = async () => {
    const existing = await prisma.idempotencyRecord.findUnique({ where });
    if (!existing) return null;
    if (
      scope.role === "EMPLOYEE" &&
      (!scope.employeeId ||
        existing.employeeId !== scope.employeeId ||
        existing.actorUserId !== scope.actorUserId)
    )
      throw new ApiError(403, "IDEMPOTENCY_ACCESS_DENIED", "Operation belongs to another employee");
    if (existing.requestHash !== requestHash)
      throw new ApiError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "Idempotency-Key was used with different content",
      );
    return {
      resourceId: existing.resourceId ?? undefined,
      responseStatus: existing.responseStatus,
      response: existing.response as Prisma.InputJsonObject,
    };
  };
  const existing = await winner();
  if (existing) return existing;
  try {
    return await prisma.$transaction(async (tx) => {
      const result = await work(tx);
      await tx.idempotencyRecord.create({
        data: {
          companyId: scope.companyId,
          operation,
          key,
          requestHash,
          actorUserId: scope.actorUserId,
          employeeId: scope.employeeId,
          resourceId: result.resourceId,
          responseStatus: result.responseStatus,
          response: jsonValue(result.response) as Prisma.InputJsonObject,
        },
      });
      return result;
    });
  } catch (error) {
    // Query after rollback. An aborted transaction cannot read its winning row.
    if ((error as { code?: string }).code === "P2002") {
      const result = await winner();
      if (result) return result;
    }
    throw error;
  }
}
