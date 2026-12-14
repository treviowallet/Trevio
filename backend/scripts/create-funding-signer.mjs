import "dotenv/config";
import { mkdir, access, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseEnvironment } from "../src/config/env.ts";
import {
  createProtectedWallet,
  fundingSecretContext,
  withFundingSigner,
} from "../src/modules/treasuries/signers.ts";
import { createFileFundingSignerSource } from "../src/gateways/funding-signer-source.ts";

try {
  const env = parseEnvironment(process.env);
  if (env.NODE_ENV !== "development" || !env.SANDBOX_FUNDING_SIGNER_FILE) throw new Error();
  const source = createFileFundingSignerSource(env);
  let wallet = await source.load(env.SANDBOX_FUNDING_SIGNER_REFERENCE);
  if (!wallet) {
    // An existing unreadable/incompatible file is an error, never rotate its key.
    try {
      await access(env.SANDBOX_FUNDING_SIGNER_FILE);
      throw new Error();
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    wallet = await createProtectedWallet(
      env.TREASURY_KEY_ENCRYPTION_KEY,
      fundingSecretContext(env.SANDBOX_FUNDING_SIGNER_REFERENCE),
    );
    await mkdir(dirname(env.SANDBOX_FUNDING_SIGNER_FILE), { recursive: true });
    await writeFile(
      env.SANDBOX_FUNDING_SIGNER_FILE,
      JSON.stringify({ reference: env.SANDBOX_FUNDING_SIGNER_REFERENCE, ...wallet }) + "\n",
      { flag: "wx", mode: 0o600 },
    );
  }
  await withFundingSigner(env, source, async () => undefined);
  process.stdout.write(
    JSON.stringify({ status: "READY", walletAddress: wallet.walletAddress }) + "\n",
  );
} catch {
  process.stderr.write(
    "Funding signer setup failed; check development configuration and preserve existing keys\n",
  );
  process.exitCode = 1;
}
