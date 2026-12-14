import { randomBytes } from "node:crypto";
import { createKeyPairSignerFromPrivateKeyBytes, type KeyPairSigner } from "@solana/kit";
import type { Environment } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../plugins/errors.js";
import { openSecret, sealSecret, type SecretContext } from "../../utils/secret-envelope.js";

// Excludes keyPair from the gateway surface. Imported private CryptoKeys are nonextractable.
export type ServerSigner = Pick<KeyPairSigner, "address" | "signMessages" | "signTransactions">;
export const treasurySecretContext = (companyId: string, treasuryId: string, reference: string) =>
  ["TREASURY_ED25519_SEED", companyId, treasuryId, reference] as const;
export const fundingSecretContext = (reference: string) =>
  ["SANDBOX_FUNDING_ED25519_SEED", reference] as const;

export async function createProtectedWallet(masterKey: string, context: SecretContext) {
  const seed = randomBytes(32);
  try {
    const signer = await createKeyPairSignerFromPrivateKeyBytes(seed, false);
    return {
      walletAddress: signer.address,
      encryptedEnvelope: sealSecret(masterKey, context, seed),
    };
  } finally {
    seed.fill(0);
  }
}

export interface FundingSignerSource {
  // Internal secret-store adapter, never a browser-supplied envelope or Treasury lookup.
  load(reference: string): Promise<{ walletAddress: string; encryptedEnvelope: unknown } | null>;
}
async function withProtectedSigner<T>(
  env: Environment,
  context: SecretContext,
  wallet: { walletAddress: string; encryptedEnvelope: unknown },
  work: (signer: ServerSigner) => Promise<T>,
): Promise<T> {
  const seed = openSecret(env.TREASURY_KEY_ENCRYPTION_KEY, context, wallet.encryptedEnvelope);
  try {
    let signer: KeyPairSigner;
    try {
      if (seed.length !== 32) throw new Error();
      signer = await createKeyPairSignerFromPrivateKeyBytes(seed, false);
      if (signer.address !== wallet.walletAddress) throw new Error();
    } catch {
      throw new ApiError(503, "SIGNER_UNAVAILABLE", "Signing service unavailable");
    }
    seed.fill(0);
    return await work({
      address: signer.address,
      signMessages: signer.signMessages,
      signTransactions: signer.signTransactions,
    });
  } finally {
    seed.fill(0);
  }
}

export async function withFundingSigner<T>(
  env: Environment,
  funding: FundingSignerSource | undefined,
  work: (signer: ServerSigner) => Promise<T>,
) {
  if (env.SOLANA_NETWORK !== "devnet" || env.PIX_MODE !== "sandbox")
    throw new ApiError(503, "SANDBOX_DISABLED", "Sandbox funding is disabled");
  const reference = env.SANDBOX_FUNDING_SIGNER_REFERENCE;
  const wallet = await funding?.load(reference);
  if (!wallet)
    throw new ApiError(503, "FUNDING_SIGNER_UNAVAILABLE", "Sandbox funding signer unavailable");
  return withProtectedSigner(env, fundingSecretContext(reference), wallet, work);
}

export function signerResolver(
  prisma: PrismaClient,
  env: Environment,
  funding?: FundingSignerSource,
) {
  return {
    async withTreasury<T>(
      companyId: string,
      treasuryId: string,
      work: (signer: ServerSigner) => Promise<T>,
    ) {
      if (env.SOLANA_NETWORK !== "devnet")
        throw new ApiError(
          503,
          "DELEGATED_SIGNER_REQUIRED",
          "Local treasury keys cannot sign on mainnet",
        );
      const treasury = await prisma.treasury.findFirst({ where: { companyId, id: treasuryId } });
      if (!treasury) throw new ApiError(404, "NOT_FOUND", "Treasury not found");
      const secret = await prisma.treasurySigner.findFirst({ where: { companyId, treasuryId } });
      if (
        !secret ||
        secret.keyVersion !== 1 ||
        secret.reference !== treasury.signerReference ||
        secret.reference === env.SANDBOX_FUNDING_SIGNER_REFERENCE
      ) {
        throw new ApiError(503, "SIGNER_UNAVAILABLE", "Signing service unavailable");
      }
      return withProtectedSigner(
        env,
        treasurySecretContext(companyId, treasuryId, secret.reference),
        {
          walletAddress: treasury.walletAddress,
          encryptedEnvelope: secret.encryptedEnvelope,
        },
        work,
      );
    },
    async withFunding<T>(work: (signer: ServerSigner) => Promise<T>) {
      return withFundingSigner(env, funding, work);
    },
  };
}
