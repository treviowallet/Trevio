import "dotenv/config";
import { z } from "zod";
import { parseEnvironment } from "../src/config/env.ts";
import { createDatabase } from "../src/plugins/database.ts";
import { createAuthGateway } from "../src/gateways/supabase-auth.ts";
import { createSolanaFundingGateway } from "../src/gateways/solana/funding.ts";
import { createFileFundingSignerSource } from "../src/gateways/funding-signer-source.ts";
import { resumeTopupDelivery } from "../src/modules/topups/recovery.ts";
import { ApiError } from "../src/plugins/errors.ts";

let database;
try {
  const args = process.argv.slice(2);
  if (args.length !== 4 || args[0] !== "--company" || args[2] !== "--order") throw new Error();
  const companyId = z.uuid().parse(args[1]),
    orderId = z.uuid().parse(args[3]),
    env = parseEnvironment(process.env);
  if (env.NODE_ENV !== "development") throw new Error();
  const token = z.string().min(1).parse(process.env.TOPUP_RECOVERY_ACCESS_TOKEN);
  const identity = await createAuthGateway(env).authenticate(token);
  database = createDatabase(env);
  const membership = await database.prisma.membership.findFirst({
    where: { companyId, authUserId: identity.userId, status: "ACTIVE", role: "ADMIN" },
  });
  if (!membership) throw new ApiError(403, "ADMIN_REQUIRED", "Active administrator is required");
  const gateway = createSolanaFundingGateway(env, createFileFundingSignerSource(env));
  const result = await resumeTopupDelivery(
    database.prisma,
    env,
    { companyId, membershipId: membership.id, actorUserId: identity.userId, role: "ADMIN" },
    orderId,
    gateway,
  );
  console.log(JSON.stringify(result));
} catch (error) {
  console.log(
    JSON.stringify({
      status: "BLOCKED",
      code: error instanceof ApiError ? error.code : "RECOVERY_CONFIGURATION_REQUIRED",
    }),
  );
  process.exitCode = 1;
} finally {
  await database?.close();
}
