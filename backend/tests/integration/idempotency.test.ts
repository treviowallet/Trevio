import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createDatabase } from "../../src/plugins/database.js";
import { idempotent, type IdempotencyScope } from "../../src/utils/idempotency.js";
import { companyFixture } from "../support/fixtures.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";

test(
  "concurrent identical requests recover the winner after rollback of the losing side effects",
  { timeout: 10000 },
  async () => {
    const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
    try {
      const fixture = await companyFixture(database.prisma);
      const scope: IdempotencyScope = {
        companyId: fixture.companyId,
        actorUserId: fixture.authUserId,
        role: "ADMIN",
      };
      const key = randomUUID();
      let started = 0;
      let release!: () => void;
      const bothStarted = new Promise<void>((resolve) => {
        release = resolve;
      });
      const create = () =>
        idempotent(database.prisma, scope, "race", key, { amount: "1.000000" }, async (tx) => {
          const name = `race-${randomUUID()}`;
          const category = await tx.category.create({
            data: { companyId: scope.companyId, name, normalizedName: name },
          });
          started += 1;
          if (started === 2) release();
          await bothStarted;
          return {
            resourceId: category.id,
            responseStatus: 201,
            response: { id: category.id, amount: "1.000000" },
          };
        });
      const [one, two] = await Promise.all([create(), create()]);
      assert.deepEqual(one, two);
      assert.equal(
        await database.prisma.idempotencyRecord.count({
          where: { companyId: scope.companyId, operation: "race", key },
        }),
        1,
      );
      assert.equal(
        await database.prisma.category.count({ where: { companyId: scope.companyId } }),
        2,
      );
      await assert.rejects(
        idempotent(database.prisma, scope, "race", key, { amount: "2.000000" }, async () => {
          throw new Error("must not run");
        }),
        { code: "IDEMPOTENCY_CONFLICT", statusCode: 409 },
      );
      await assert.rejects(
        idempotent(database.prisma, scope, "missing", "", {}, async () => {
          throw new Error("must not run");
        }),
        { statusCode: 400 },
      );
    } finally {
      await database.close();
    }
  },
);

test("employee replay checks ownership before comparing or returning content", async () => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  try {
    const fixture = await companyFixture(database.prisma);
    const scope: IdempotencyScope = {
      companyId: fixture.companyId,
      actorUserId: fixture.authUserId,
      role: "EMPLOYEE",
      employeeId: fixture.employee.id,
    };
    const first = await idempotent(
      database.prisma,
      scope,
      "expense-fixture",
      "key",
      {},
      async () => ({
        resourceId: fixture.expense.id,
        responseStatus: 202,
        response: { amount: "1.000000" },
      }),
    );
    assert.deepEqual(
      await idempotent(database.prisma, scope, "expense-fixture", "key", {}, async () => {
        throw new Error("must not run");
      }),
      first,
    );
    await assert.rejects(
      idempotent(
        database.prisma,
        { ...scope, actorUserId: randomUUID() },
        "expense-fixture",
        "key",
        {},
        async () => {
          throw new Error("must not run");
        },
      ),
      { statusCode: 403 },
    );
    const b = await companyFixture(database.prisma);
    const other = await idempotent(
      database.prisma,
      { companyId: b.companyId, actorUserId: b.authUserId, role: "ADMIN" },
      "expense-fixture",
      "key",
      {},
      async () => ({
        resourceId: b.expense.id,
        responseStatus: 202,
        response: { amount: "2.000000" },
      }),
    );
    assert.notEqual(other.resourceId, first.resourceId);
  } finally {
    await database.close();
  }
});

test("failed work leaves no idempotency record or business effect and can be retried", async () => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  try {
    const fixture = await companyFixture(database.prisma);
    const scope: IdempotencyScope = {
      companyId: fixture.companyId,
      actorUserId: fixture.authUserId,
      role: "ADMIN",
    };
    const key = randomUUID();
    await assert.rejects(
      idempotent(database.prisma, scope, "rollback", key, {}, async (tx) => {
        await tx.category.create({
          data: { companyId: scope.companyId, name: "Rollback", normalizedName: "rollback" },
        });
        throw new Error("Injected job failure");
      }),
      /Injected job failure/,
    );
    assert.equal(
      await database.prisma.category.count({
        where: { companyId: scope.companyId, normalizedName: "rollback" },
      }),
      0,
    );
    assert.equal(
      await database.prisma.idempotencyRecord.count({ where: { companyId: scope.companyId, key } }),
      0,
    );
    await idempotent(database.prisma, scope, "rollback", key, {}, async () => ({
      responseStatus: 201,
      response: {},
    }));
  } finally {
    await database.close();
  }
});
