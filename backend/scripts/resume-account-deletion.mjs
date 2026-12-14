import "dotenv/config";
import { z } from "zod";
import { parseEnvironment } from "../src/config/env.js";
import { createDatabase } from "../src/plugins/database.js";
import { createAccountDeletionGateway } from "../src/gateways/account-deletion.js";
import { finishAccountDeletion } from "../src/modules/auth/account-deletion.js";

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--user-id" || !z.uuid().safeParse(args[1]).success) {
  console.error(
    "Usage: npm run account:deletion:resume -- --user-id UUID (existing confirmed request only)",
  );
  process.exitCode = 1;
} else {
  const env = parseEnvironment(process.env);
  const gateway = createAccountDeletionGateway(env);
  if (!gateway.available()) throw new Error("SUPABASE_SECRET_KEY_REQUIRED");
  const database = createDatabase(env);
  try {
    const status = await finishAccountDeletion(database.prisma, gateway, args[1]);
    console.log(JSON.stringify({ status }));
    if (status !== "DELETED") process.exitCode = 1;
  } catch {
    console.error(
      "Unable to resume account deletion. Check the existing confirmed request and server configuration.",
    );
    process.exitCode = 1;
  } finally {
    await database.close();
  }
}
