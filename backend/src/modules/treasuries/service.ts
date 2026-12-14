import { randomUUID } from "node:crypto";
import type { Environment } from "../../config/env.js";
import type { PrismaClient, Treasury } from "../../generated/prisma/client.js";
import { lockMembership, requireAdmin, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { idempotent } from "../../utils/idempotency.js";
import { jsonObject } from "../../utils/json.js";
import { databaseTime } from "../../utils/database-clock.js";
import { createProtectedWallet, treasurySecretContext } from "./signers.js";
import type { TreasuryCreate, TreasuryList, TreasuryPatch } from "./schemas.js";
import { treasuryResponseSchema } from "./schemas.js";

// Explicit allowlist: adding a private storage column never adds it to responses or audits.
export function treasuryDto(treasury: Treasury) {
  return treasuryResponseSchema.parse({
    id: treasury.id,
    name: treasury.name,
    status: treasury.status,
    network: treasury.network,
    walletAddress: treasury.walletAddress,
    tokenMint: treasury.tokenMint,
    createdAt: treasury.createdAt.toISOString(),
    updatedAt: treasury.updatedAt.toISOString(),
  });
}
export function treasuryService(prisma: PrismaClient, env: Environment) {
  const find = async (scope: CompanyScope, id: string) => {
    requireAdmin(scope);
    const treasury = await prisma.treasury.findFirst({ where: { companyId: scope.companyId, id } });
    if (!treasury) throw new ApiError(404, "NOT_FOUND", "Treasury not found");
    return treasury;
  };
  return {
    async create(scope: CompanyScope, data: TreasuryCreate, key: string) {
      requireAdmin(scope);
      if (env.SOLANA_NETWORK !== "devnet")
        throw new ApiError(
          503,
          "DELEGATED_SIGNER_REQUIRED",
          "Mainnet requires the validated delegated wallet integration",
        );
      return idempotent(prisma, scope, "TREASURY_CREATE", key, data, async (tx) => {
        await lockMembership(tx, scope, true);
        const id = randomUUID();
        const reference = `treasury:${id}:${randomUUID()}`;
        const wallet = await createProtectedWallet(
          env.TREASURY_KEY_ENCRYPTION_KEY,
          treasurySecretContext(scope.companyId, id, reference),
        );
        const treasury = await tx.treasury.create({
          data: {
            id,
            companyId: scope.companyId,
            name: data.name,
            network: env.SOLANA_NETWORK,
            tokenMint: env.USDC_MINT,
            walletAddress: wallet.walletAddress,
            signerReference: reference,
          },
        });
        await tx.treasurySigner.create({
          data: {
            companyId: scope.companyId,
            treasuryId: id,
            reference,
            encryptedEnvelope: wallet.encryptedEnvelope,
          },
        });
        await tx.outboxMessage.create({
          data: {
            companyId: scope.companyId,
            kind: "TREASURY_PROVISIONING",
            deduplicationKey: id,
            nextRunAt: await databaseTime(tx),
            payload: { treasuryId: id },
          },
        });
        const response = jsonObject(treasuryDto(treasury));
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action: "TREASURY_CREATED",
            entityType: "Treasury",
            entityId: id,
            after: response,
          },
        });
        return { resourceId: id, responseStatus: 201, response };
      });
    },
    async get(scope: CompanyScope, id: string) {
      return treasuryDto(await find(scope, id));
    },
    async list(scope: CompanyScope, query: TreasuryList) {
      requireAdmin(scope);
      const cursor = query.cursor ? await find(scope, query.cursor) : undefined;
      const cursorId = cursor?.id ?? null;
      // Compare timestamps inside PostgreSQL: JS Date truncates database microseconds
      // and can otherwise repeat the cursor row even with a (createdAt, id) ordering.
      const ids = await prisma.$queryRaw<
        { id: string }[]
      >`SELECT id FROM trevio.treasuries WHERE company_id=${scope.companyId}::uuid AND (${cursorId}::uuid IS NULL OR (created_at,id) > (SELECT created_at,id FROM trevio.treasuries WHERE company_id=${scope.companyId}::uuid AND id=${cursorId}::uuid)) ORDER BY created_at,id LIMIT ${query.limit + 1}`;
      const rows = await prisma.treasury.findMany({
        where: {
          companyId: scope.companyId,
          id: { in: ids.map((row) => row.id) },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: query.limit + 1,
      });
      return {
        items: rows.slice(0, query.limit).map(treasuryDto),
        nextCursor: rows.length > query.limit ? rows[query.limit - 1].id : null,
      };
    },
    async patch(scope: CompanyScope, id: string, data: TreasuryPatch) {
      requireAdmin(scope);
      return prisma.$transaction(async (tx) => {
        await lockMembership(tx, scope, true);
        await tx.$queryRaw`SELECT id FROM trevio.treasuries WHERE company_id=${scope.companyId}::uuid AND id=${id}::uuid FOR UPDATE`;
        const before = await tx.treasury.findFirst({ where: { companyId: scope.companyId, id } });
        if (!before) throw new ApiError(404, "NOT_FOUND", "Treasury not found");
        const reactivate = data.status === "ACTIVE" && before.status !== "ACTIVE";
        const treasury = await tx.treasury.update({
          where: { companyId_id: { companyId: scope.companyId, id } },
          data: {
            ...(data.name !== undefined ? { name: data.name } : {}),
            ...(data.status ? { status: reactivate ? "PROVISIONING" : data.status } : {}),
          },
        });
        if (reactivate) {
          const nextRunAt = await databaseTime(tx);
          // Recheck fee payer / ATA before activation, even for previously active wallets.
          await tx.outboxMessage.upsert({
            where: {
              companyId_kind_deduplicationKey: {
                companyId: scope.companyId,
                kind: "TREASURY_PROVISIONING",
                deduplicationKey: id,
              },
            },
            create: {
              companyId: scope.companyId,
              kind: "TREASURY_PROVISIONING",
              deduplicationKey: id,
              nextRunAt,
              payload: { treasuryId: id },
            },
            update: {
              status: "READY",
              nextRunAt,
              leaseToken: null,
              leaseUntil: null,
              lastError: null,
            },
          });
        }
        await tx.auditEvent.create({
          data: {
            companyId: scope.companyId,
            actorUserId: scope.actorUserId,
            action: "TREASURY_UPDATED",
            entityType: "Treasury",
            entityId: id,
            before: jsonObject(treasuryDto(before)),
            after: jsonObject(treasuryDto(treasury)),
          },
        });
        return treasuryDto(treasury);
      });
    },
  };
}
