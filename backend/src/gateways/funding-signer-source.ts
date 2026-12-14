import { open } from "node:fs/promises";
import { z } from "zod";
import { isAddress } from "@solana/kit";
import type { Environment } from "../config/env.js";
import type { FundingSignerSource } from "../modules/treasuries/signers.js";

// Trusted server configuration, separate from the Treasury table and HTTP input.
// Local development can mount this encrypted JSON. Production must provide its
// secret-store adapter or explicitly provision a server-only mounted secret file.
const fileSchema = z.strictObject({
  reference: z.string().min(1),
  walletAddress: z.string().refine(isAddress),
  encryptedEnvelope: z.unknown(),
});
export function createFileFundingSignerSource(env: Environment): FundingSignerSource {
  return {
    async load(reference) {
      if (!env.SANDBOX_FUNDING_SIGNER_FILE || reference !== env.SANDBOX_FUNDING_SIGNER_REFERENCE)
        return null;
      let handle;
      try {
        handle = await open(env.SANDBOX_FUNDING_SIGNER_FILE, "r");
        const size = (await handle.stat()).size;
        if (size < 1 || size > 16384) return null;
        const bytes = Buffer.alloc(16385);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
        if (bytesRead > 16384) return null;
        const parsed = fileSchema.safeParse(
          JSON.parse(bytes.subarray(0, bytesRead).toString("utf8")),
        );
        if (!parsed.success || parsed.data.reference !== reference) return null;
        return {
          walletAddress: parsed.data.walletAddress,
          encryptedEnvelope: parsed.data.encryptedEnvelope,
        };
      } catch {
        return null;
      } finally {
        await handle?.close().catch(() => undefined);
      }
    },
  };
}
