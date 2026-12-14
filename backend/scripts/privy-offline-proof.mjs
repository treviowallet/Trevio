import "dotenv/config";
import { parseArgs } from "node:util";
import { parseEnvironment } from "../src/config/env.ts";
import { OfflineProofError, runOfflineWalletProof } from "../src/gateways/privy-proof-signing.ts";

try {
  const { values } = parseArgs({
    options: { wallet: { type: "string" }, expect: { type: "string" } },
  });
  if (!values.wallet || !["allowed", "denied"].includes(values.expect)) throw new Error();
  const key = process.env.PRIVY_AUTHORIZATION_PRIVATE_KEY || process.env.PRIVY_WALLET_KEY;
  if (!key) throw new Error();
  const env = parseEnvironment(process.env);
  const result = await runOfflineWalletProof(env, values.wallet, key, values.expect);
  console.log(JSON.stringify({ proof: "offline_message_only", ...result }));
} catch (error) {
  process.stderr.write(
    `${error instanceof OfflineProofError ? error.message : "Prova não iniciada: confira argumentos e configuração local"}. Nenhum pagamento foi enviado.\n`,
  );
  process.exitCode = 1;
}
