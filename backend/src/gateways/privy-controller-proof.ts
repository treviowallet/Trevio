import { isAddress } from "@solana/kit";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import { createPrivyIdentityGateway, privyUserIdSchema } from "./privy-identity.js";
import { createPrivyWalletProofGateway, proofResourceId } from "./privy-wallet-proof.js";

export const controllerReferenceSchema = z
  .object({
    version: z.literal(1),
    network: z.literal("devnet"),
    appId: z.string().min(1),
    walletId: proofResourceId,
    walletAddress: z.string().refine(isAddress),
    supabaseUserId: z.uuid(),
    privyUserId: privyUserIdSchema,
    ownerQuorumId: proofResourceId,
  })
  .strict();

// Read-only: never create a user/wallet, sign, change ownership or delegate.
export async function readControllerReference(
  env: Environment,
  walletId: string,
  transport: typeof fetch = fetch,
) {
  try {
    if (
      env.NODE_ENV === "production" ||
      env.SOLANA_NETWORK !== "devnet" ||
      !env.PRIVY_APP_ID ||
      !env.PRIVY_APP_SECRET ||
      !proofResourceId.safeParse(walletId).success
    )
      throw new Error();
    const get = async (path: string): Promise<unknown> => {
      const response = await transport(`https://api.privy.io/v1/${path}`, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(env.PRIVY_REQUEST_TIMEOUT_MS),
        headers: {
          Authorization: `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString("base64")}`,
          "privy-app-id": env.PRIVY_APP_ID!,
        },
      });
      if (!response.ok) throw new Error();
      return response.json();
    };
    const wallet = z
      .object({
        id: z.literal(walletId),
        owner_id: proofResourceId,
        external_id: z.string().regex(/^trevio-proof-/),
      })
      .parse(await get(`wallets/${walletId}`));
    const supabaseUserId = z.uuid().parse(wallet.external_id.slice("trevio-proof-".length));
    const quorum = z
      .object({ user_ids: z.array(privyUserIdSchema).length(1) })
      .parse(await get(`key_quorums/${wallet.owner_id}`));
    const privyUserId = quorum.user_ids[0];
    await createPrivyIdentityGateway(env, transport).verifyLink(supabaseUserId, privyUserId);
    const current = await createPrivyWalletProofGateway(env, transport).wallet(
      supabaseUserId,
      privyUserId,
      false,
    );
    // Recovery must be checked while automation is disabled, before granting again.
    if (current.walletId !== walletId || current.delegation !== "NONE") throw new Error();
    return controllerReferenceSchema.parse({
      version: 1,
      network: "devnet",
      appId: env.PRIVY_APP_ID,
      walletId,
      walletAddress: current.walletAddress,
      supabaseUserId,
      privyUserId,
      ownerQuorumId: current.ownerQuorumId,
    });
  } catch {
    throw new Error(
      "Controlador não verificado: confira identidade, carteira de prova e delegação NONE. Nenhuma alteração foi realizada.",
    );
  }
}

export function verifyControllerReference(expected: unknown, current: unknown) {
  const reference = controllerReferenceSchema.safeParse(expected);
  const actual = controllerReferenceSchema.safeParse(current);
  if (
    !reference.success ||
    !actual.success ||
    Object.keys(reference.data).some(
      (key) =>
        reference.data[key as keyof typeof reference.data] !==
        actual.data[key as keyof typeof actual.data],
    )
  )
    throw new Error(
      "A referência do controlador divergiu. Não recrie a referência para ocultar a mudança; investigue antes de autorizar novamente.",
    );
  return {
    controllerUnchanged: true,
    identityLinkVerified: true,
    delegation: "NONE",
    paymentsEnabled: false,
  } as const;
}
