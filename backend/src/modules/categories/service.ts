import type { Category, PrismaClient } from "../../generated/prisma/client.js";
import { requireAdmin, lockMembership, type CompanyScope } from "../../plugins/auth.js";
import { ApiError } from "../../plugins/errors.js";
import { jsonObject } from "../../utils/json.js";
import type { CategoryCreate, CategoryList, CategoryPatch } from "./schemas.js";

export function categoryDto(category: Category) {
  return {
    id: category.id,
    name: category.name,
    description: category.description,
    status: category.status,
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}
function conflict(error: unknown): never {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")
    throw new ApiError(
      409,
      "CATEGORY_NAME_CONFLICT",
      "Category name already exists in this company",
    );
  throw error;
}
export function categoryService(prisma: PrismaClient) {
  const find = async (scope: CompanyScope, id: string) => {
    requireAdmin(scope);
    const row = await prisma.category.findFirst({ where: { companyId: scope.companyId, id } });
    if (!row) throw new ApiError(404, "NOT_FOUND", "Category not found");
    return row;
  };
  return {
    async get(scope: CompanyScope, id: string) {
      return categoryDto(await find(scope, id));
    },
    async list(scope: CompanyScope, query: CategoryList) {
      requireAdmin(scope);
      const cursor = query.cursor ? (await find(scope, query.cursor)).id : null;
      const status = query.status ?? null;
      const ids = await prisma.$queryRaw<
        { id: string }[]
      >`SELECT id FROM trevio.categories WHERE company_id=${scope.companyId}::uuid AND (${status}::text IS NULL OR status::text=${status}) AND (${cursor}::uuid IS NULL OR (created_at,id) > (SELECT created_at,id FROM trevio.categories WHERE company_id=${scope.companyId}::uuid AND id=${cursor}::uuid)) ORDER BY created_at,id LIMIT ${query.limit + 1}`;
      const rows = await prisma.category.findMany({
        where: { companyId: scope.companyId, id: { in: ids.map((row) => row.id) } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      return {
        items: rows.slice(0, query.limit).map(categoryDto),
        nextCursor: rows.length > query.limit ? rows[query.limit - 1].id : null,
      };
    },
    async create(scope: CompanyScope, data: CategoryCreate) {
      requireAdmin(scope);
      return prisma
        .$transaction(async (tx) => {
          await lockMembership(tx, scope, true);
          // Match database collation/casing exactly, including Unicode names.
          const [normalized] = await tx.$queryRaw<
            { name: string }[]
          >`SELECT lower(btrim(${data.name})) AS name`;
          const row = await tx.category.create({
            data: { companyId: scope.companyId, ...data, normalizedName: normalized.name },
          });
          const dto = categoryDto(row);
          await tx.auditEvent.create({
            data: {
              companyId: scope.companyId,
              actorUserId: scope.actorUserId,
              action: "CATEGORY_CREATED",
              entityType: "Category",
              entityId: row.id,
              after: jsonObject(dto),
            },
          });
          return dto;
        })
        .catch(conflict);
    },
    async patch(scope: CompanyScope, id: string, data: CategoryPatch) {
      requireAdmin(scope);
      return prisma
        .$transaction(async (tx) => {
          await lockMembership(tx, scope, true);
          await tx.$queryRaw`SELECT id FROM trevio.categories WHERE company_id=${scope.companyId}::uuid AND id=${id}::uuid FOR UPDATE`;
          const before = await tx.category.findFirst({ where: { companyId: scope.companyId, id } });
          if (!before) throw new ApiError(404, "NOT_FOUND", "Category not found");
          const [normalized] = await tx.$queryRaw<
            { name: string }[]
          >`SELECT lower(btrim(${data.name ?? before.name})) AS name`;
          const row = await tx.category.update({
            where: { companyId_id: { companyId: scope.companyId, id } },
            data: { ...data, normalizedName: normalized.name },
          });
          await tx.auditEvent.create({
            data: {
              companyId: scope.companyId,
              actorUserId: scope.actorUserId,
              action: "CATEGORY_UPDATED",
              entityType: "Category",
              entityId: id,
              before: jsonObject(categoryDto(before)),
              after: jsonObject(categoryDto(row)),
            },
          });
          return categoryDto(row);
        })
        .catch(conflict);
    },
  };
}
