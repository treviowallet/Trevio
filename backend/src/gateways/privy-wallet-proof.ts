import { createHash } from "node:crypto";
import { isAddress } from "@solana/kit";
import { z } from "zod";
import type { Environment } from "../config/env.js";
import { ApiError } from "../plugins/errors.js";
import {
  transactionProofRules,
  validateTransactionProofPolicy,
} from "./privy-transaction-policy.js";

export const PROOF_MESSAGE_PREFIX = "Trevio delegation proof v1\n";
export const proofResourceId = z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/);
export const proofRules = [
  {
    name: "Somente desafio sem transferencia",
    method: "signMessage",
    conditions: [
      {
        field_source: "message",
        field: "content",
        operator: "starts_with",
        value: PROOF_MESSAGE_PREFIX,
      },
      { field_source: "message", field: "byte_length", operator: "lte", value: "256" },
    ],
    action: "ALLOW",
  },
];

const walletSchema = z.object({
  id: proofResourceId,
  address: z.string().refine(isAddress),
  chain_type: z.literal("solana"),
  external_id: z.string(),
  owner_id: proofResourceId,
  policy_ids: z.array(z.string()),
  archived_at: z.number().nullable().optional(),
  additional_signers: z.array(
    z.object({ signer_id: z.string(), override_policy_ids: z.array(z.string()) }),
  ),
});
type Wallet = z.infer<typeof walletSchema>;
export type ProofWalletState = {
  walletId: string;
  walletAddress: string;
  ownerQuorumId: string;
  signerQuorumId: string;
  controllerVerified: true;
  delegation: "NONE" | "SCOPED" | "SCOPED_TRANSACTION" | "UNEXPECTED";
  policyId: string | null;
  paymentsEnabled: false;
};
export interface PrivyWalletProofGateway {
  wallet(supabaseUserId: string, privyUserId: string, create: boolean): Promise<ProofWalletState>;
  preparePolicy(
    supabaseUserId: string,
    privyUserId: string,
  ): Promise<{ policyId: string; signerQuorumId: string }>;
  prepareTransactionPolicy?(
    supabaseUserId: string,
    privyUserId: string,
  ): Promise<{ policyId: string; signerQuorumId: string }>;
}
const invalid = () =>
  new ApiError(
    403,
    "PRIVY_PROOF_CONTROL_UNVERIFIED",
    "Wallet control or restricted policy could not be verified",
  );

export function validateProofPolicy(data: unknown, ownerQuorumId: string): string {
  const policy = z
    .object({
      id: proofResourceId,
      owner_id: z.literal(ownerQuorumId),
      chain_type: z.literal("solana"),
      version: z.literal("1.0"),
      rules: z
        .array(
          z.object({
            method: z.literal("signMessage"),
            action: z.literal("ALLOW"),
            conditions: z.array(
              z.object({
                field_source: z.literal("message"),
                field: z.string(),
                operator: z.string(),
                value: z.string(),
              }),
            ),
          }),
        )
        .length(1),
    })
    .safeParse(data);
  if (!policy.success) throw invalid();
  const conditions = policy.data.rules[0].conditions;
  if (
    conditions.length !== 2 ||
    !conditions.some(
      (c) =>
        c.field === "content" && c.operator === "starts_with" && c.value === PROOF_MESSAGE_PREFIX,
    ) ||
    !conditions.some((c) => c.field === "byte_length" && c.operator === "lte" && c.value === "256")
  )
    throw invalid();
  return policy.data.id;
}

export function createPrivyWalletProofGateway(
  env: Environment,
  transport: typeof fetch = fetch,
): PrivyWalletProofGateway {
  function configured() {
    if (
      env.NODE_ENV === "production" ||
      env.SOLANA_NETWORK !== "devnet" ||
      !env.PRIVY_APP_ID ||
      !env.PRIVY_APP_SECRET ||
      !proofResourceId.safeParse(env.PRIVY_SIGNER_QUORUM_ID).success
    )
      throw new ApiError(
        503,
        "PRIVY_PROOF_UNAVAILABLE",
        "Wallet proof requires development, Devnet and configured credentials",
      );
  }
  async function request(
    path: string,
    body?: unknown,
    key?: string,
    allowMissing = false,
  ): Promise<unknown> {
    configured();
    try {
      const response = await transport(`https://api.privy.io/v1/${path}`, {
        method: body === undefined ? "GET" : "POST",
        redirect: "error",
        signal: AbortSignal.timeout(env.PRIVY_REQUEST_TIMEOUT_MS),
        headers: {
          Authorization: `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString("base64")}`,
          "privy-app-id": env.PRIVY_APP_ID!,
          "Content-Type": "application/json",
          ...(key ? { "privy-idempotency-key": key } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (allowMissing && response.status === 404) return null;
      if (!response.ok) throw new Error();
      return await response.json();
    } catch {
      throw new ApiError(503, "PRIVY_PROOF_UNAVAILABLE", "Wallet proof provider is unavailable");
    }
  }
  async function controlled(
    supabaseUserId: string,
    privyUserId: string,
    create: boolean,
  ): Promise<Wallet> {
    configured();
    if (
      !z.uuid().safeParse(supabaseUserId).success ||
      !/^did:privy:[a-zA-Z0-9_-]+$/.test(privyUserId)
    )
      throw invalid();
    const externalId = `trevio-proof-${supabaseUserId}`;
    let raw = await request(`wallets/ext_wal_${externalId}`, undefined, undefined, true);
    if (!raw && create) {
      try {
        raw = await request(
          "wallets",
          {
            chain_type: "solana",
            external_id: externalId,
            display_name: "Trevio proof - sem fundos reais",
            owner: { user_id: privyUserId },
          },
          createHash("sha256").update(externalId).digest("hex"),
        );
      } catch (error) {
        // Creation can have committed remotely even when its response was lost.
        raw = await request(`wallets/ext_wal_${externalId}`, undefined, undefined, true);
        if (!raw) throw error;
      }
    }
    const parsed = walletSchema.safeParse(raw);
    if (
      !parsed.success ||
      parsed.data.external_id !== externalId ||
      parsed.data.archived_at != null ||
      parsed.data.owner_id === env.PRIVY_SIGNER_QUORUM_ID ||
      parsed.data.policy_ids.length
    )
      throw invalid();
    const quorum = z
      .object({
        id: z.literal(parsed.data.owner_id),
        authorization_threshold: z.literal(1),
        user_ids: z.array(z.literal(privyUserId)).length(1),
        authorization_keys: z.array(z.unknown()).length(0),
        key_quorum_ids: z.array(z.string()).max(0).optional(),
      })
      .safeParse(await request(`key_quorums/${encodeURIComponent(parsed.data.owner_id)}`));
    if (!quorum.success) throw invalid();
    return parsed.data;
  }
  return {
    async wallet(userId, privyUserId, create) {
      const wallet = await controlled(userId, privyUserId, create);
      let delegation: ProofWalletState["delegation"] = wallet.additional_signers.length
        ? "UNEXPECTED"
        : "NONE";
      let policyId: string | null = null;
      const signer = wallet.additional_signers[0];
      if (
        wallet.additional_signers.length === 1 &&
        signer.signer_id === env.PRIVY_SIGNER_QUORUM_ID &&
        signer.override_policy_ids.length === 1 &&
        proofResourceId.safeParse(signer.override_policy_ids[0]).success
      ) {
        const policy = await request(
          `policies/${encodeURIComponent(signer.override_policy_ids[0])}`,
        );
        try {
          policyId = validateProofPolicy(policy, wallet.owner_id);
          delegation = "SCOPED";
        } catch {
          policyId = validateTransactionProofPolicy(
            policy,
            wallet.owner_id,
            wallet.address,
          ).policyId;
          delegation = "SCOPED_TRANSACTION";
        }
      }
      return {
        walletId: wallet.id,
        walletAddress: wallet.address,
        ownerQuorumId: wallet.owner_id,
        signerQuorumId: env.PRIVY_SIGNER_QUORUM_ID!,
        controllerVerified: true,
        delegation,
        policyId,
        paymentsEnabled: false,
      };
    },
    async preparePolicy(userId, privyUserId) {
      const wallet = await controlled(userId, privyUserId, false);
      if (wallet.additional_signers.length) throw invalid();
      const policy = await request(
        "policies",
        {
          version: "1.0",
          name: `Trevio proof ${wallet.id}`,
          chain_type: "solana",
          owner_id: wallet.owner_id,
          rules: proofRules,
        },
        createHash("sha256").update(`trevio-proof-policy-${wallet.id}`).digest("hex"),
      );
      const id = validateProofPolicy(policy, wallet.owner_id);
      validateProofPolicy(await request(`policies/${encodeURIComponent(id)}`), wallet.owner_id);
      return { policyId: id, signerQuorumId: env.PRIVY_SIGNER_QUORUM_ID! };
    },
    async prepareTransactionPolicy(userId, privyUserId) {
      const wallet = await controlled(userId, privyUserId, false);
      if (wallet.additional_signers.length) throw invalid();
      const startsAt = Math.floor(Date.now() / 300000) * 300;
      const policy = await request(
        "policies",
        {
          version: "1.0",
          name: `Trevio sign-only ${wallet.id}`,
          chain_type: "solana",
          owner_id: wallet.owner_id,
          rules: transactionProofRules(wallet.address, startsAt),
        },
        createHash("sha256").update(`trevio-sign-only-${wallet.id}-${startsAt}`).digest("hex"),
      );
      const result = validateTransactionProofPolicy(policy, wallet.owner_id, wallet.address);
      validateTransactionProofPolicy(
        await request(`policies/${encodeURIComponent(result.policyId)}`),
        wallet.owner_id,
        wallet.address,
      );
      return { policyId: result.policyId, signerQuorumId: env.PRIVY_SIGNER_QUORUM_ID! };
    },
  };
}
