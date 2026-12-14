import { z } from "zod";
import {
  solanaNetworkSchema,
  nativeUsdcSchema,
  matchesNativeUsdc,
} from "../../config/solana-network.js";

const name = z.string().trim().normalize().min(1).max(100);
export const treasuryCreateSchema = z.strictObject({ name });
export const treasuryPatchSchema = z
  .strictObject({
    name: name.optional(),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const treasuryParamsSchema = z.strictObject({ id: z.uuid() });
export const treasuryListSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.uuid().optional(),
});
export const treasuryResponseSchema = z
  .strictObject({
    id: z.uuid(),
    name: z.string(),
    status: z.enum(["PROVISIONING", "ACTIVE", "INACTIVE", "PROVISIONING_FAILED"]),
    network: solanaNetworkSchema,
    walletAddress: z.string(),
    tokenMint: nativeUsdcSchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .refine(
    (value) => matchesNativeUsdc(value.network, value.tokenMint),
    "Network and mint mismatch",
  );
export type TreasuryCreate = z.infer<typeof treasuryCreateSchema>;
export type TreasuryPatch = z.infer<typeof treasuryPatchSchema>;
export type TreasuryList = z.infer<typeof treasuryListSchema>;
