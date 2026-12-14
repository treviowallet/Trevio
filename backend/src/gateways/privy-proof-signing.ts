import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { createRequire } from "node:module";
import { address, getPublicKeyFromAddress, signatureBytes, verifySignature } from "@solana/kit";
import type { Environment } from "../config/env.js";
import { DEVNET_GENESIS_HASH } from "./solana/rpc.js";
import { ApiError } from "../plugins/errors.js";
import {
  createPrivyWalletProofGateway,
  proofResourceId,
  PROOF_MESSAGE_PREFIX,
} from "./privy-wallet-proof.js";
import { z } from "zod";
const canonicalize = createRequire(import.meta.url)("canonicalize") as (
  value: unknown,
) => string | undefined;

export function proofAuthorizationSignature(
  appId: string,
  keyValue: string,
  method: "POST" | "PATCH",
  url: string,
  body: unknown,
  expiry: string,
) {
  if (!/^https:\/\/api\.privy\.io\/v1\/wallets\/[a-zA-Z0-9_-]+(?:\/rpc)?$/.test(url))
    throw new Error("Invalid proof URL");
  const value = keyValue.replace(/^wallet-auth:/, "");
  let privateKey;
  if (value.startsWith("-----")) privateKey = createPrivateKey(value);
  else {
    for (const type of ["pkcs8", "sec1"] as const) {
      try {
        privateKey = createPrivateKey({ key: Buffer.from(value, "base64"), format: "der", type });
        break;
      } catch {
        /* Accept the previously supported encodings without logging key bytes. */
      }
    }
  }
  if (!privateKey) throw new Error("Invalid proof authorization key");
  if (
    privateKey.asymmetricKeyType !== "ec" ||
    privateKey.asymmetricKeyDetails?.namedCurve !== "prime256v1"
  )
    throw new Error("Invalid proof authorization key");
  const payload = canonicalize({
    version: 1,
    method,
    url,
    body,
    headers: { "privy-app-id": appId, "privy-request-expiry": expiry },
  });
  if (!payload) throw new Error("Invalid proof payload");
  return sign("sha256", Buffer.from(payload), privateKey).toString("base64");
}

export class OfflineProofError extends Error {
  constructor(
    readonly stage: string,
    readonly httpStatus?: number,
  ) {
    super(`Prova interrompida na etapa: ${stage}${httpStatus ? ` (HTTP ${httpStatus})` : ""}`);
    this.name = "OfflineProofError";
  }
}

// Wallet RPC omits code; wallet PATCH returns invalid_data for the same quorum rejection.
// Do not accept other explicit codes or unrelated 401 responses.
async function isAuthorizationRejection(response: Response) {
  if (response.status === 403) {
    await response.body?.cancel();
    return true;
  }
  if (response.status !== 401) {
    await response.body?.cancel();
    return false;
  }
  const body = z
    .object({ code: z.literal("invalid_data").optional(), error: z.string() })
    .safeParse(await response.json().catch(() => null));
  return body.success && /authorization signatures/i.test(body.data.error);
}

// Internal CLI-only challenge. This adapter has no transaction or broadcast method.
export async function runOfflineWalletProof(
  env: Environment,
  walletId: string,
  authorizationKey: string,
  expect: "allowed" | "denied",
  transport: typeof fetch = fetch,
) {
  let stage = "configuracao";
  let httpStatus: number | undefined;
  try {
    if (
      env.NODE_ENV === "production" ||
      env.SOLANA_NETWORK !== "devnet" ||
      !proofResourceId.safeParse(walletId).success ||
      !env.PRIVY_APP_ID ||
      !env.PRIVY_APP_SECRET
    )
      throw new ApiError(
        503,
        "PRIVY_PROOF_UNAVAILABLE",
        "Offline proof requires development and Devnet",
      );
    const basic = `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString("base64")}`;
    const get = async (path: string) => {
      const response = await transport(`https://api.privy.io/v1/${path}`, {
        redirect: "error",
        signal: AbortSignal.timeout(env.PRIVY_REQUEST_TIMEOUT_MS),
        headers: { Authorization: basic, "privy-app-id": env.PRIVY_APP_ID! },
      });
      httpStatus = response.status;
      if (!response.ok) throw new Error("Proof lookup failed");
      return response.json() as Promise<unknown>;
    };
    stage = "carteira_e_controlador";
    const rawWallet = z
      .object({ external_id: z.string(), owner_id: proofResourceId })
      .parse(await get(`wallets/${walletId}`));
    const userId = z.uuid().parse(rawWallet.external_id.replace(/^trevio-proof-/, ""));
    const owner = z
      .object({ user_ids: z.array(z.string().regex(/^did:privy:/)).length(1) })
      .parse(await get(`key_quorums/${rawWallet.owner_id}`));
    const current = await createPrivyWalletProofGateway(env, transport).wallet(
      userId,
      owner.user_ids[0],
      false,
    );
    if (
      current.walletId !== walletId ||
      current.delegation !== (expect === "allowed" ? "SCOPED" : "NONE")
    )
      throw new Error(
        "Unexpected delegation state; do not infer revocation from an unrelated failure",
      );
    stage = "rede_devnet";
    httpStatus = undefined;
    const genesisResponse = await transport(env.SOLANA_RPC_URL, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(env.SOLANA_RPC_TIMEOUT_MS),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash" }),
    });
    httpStatus = genesisResponse.status;
    const genesis = z
      .object({ result: z.literal(DEVNET_GENESIS_HASH) })
      .safeParse(await genesisResponse.json());
    if (!genesisResponse.ok || !genesis.success) throw new Error("Devnet RPC verification failed");
    const message = Buffer.from(`${PROOF_MESSAGE_PREFIX}wallet:${walletId}\nnonce:${randomUUID()}`);
    const authorized = async (method: "POST" | "PATCH", suffix: string, body: unknown) => {
      const url = `https://api.privy.io/v1/wallets/${walletId}${suffix}`;
      const expiry = String(Date.now() + 30000);
      const signature = proofAuthorizationSignature(
        env.PRIVY_APP_ID!,
        authorizationKey,
        method,
        url,
        body,
        expiry,
      );
      return transport(url, {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(env.PRIVY_REQUEST_TIMEOUT_MS),
        headers: {
          Authorization: basic,
          "privy-app-id": env.PRIVY_APP_ID!,
          "Content-Type": "application/json",
          "privy-request-expiry": expiry,
          "privy-authorization-signature": signature,
        },
        body: JSON.stringify(body),
      });
    };
    stage = "assinatura_offline";
    httpStatus = undefined;
    const response = await authorized("POST", "/rpc", {
      method: "signMessage",
      params: { message: message.toString("base64"), encoding: "base64" },
    });
    httpStatus = response.status;
    if (expect === "denied") {
      if (!(await isAuthorizationRejection(response)))
        throw new Error("Expected provider authorization rejection");
      return { delegation: "NONE", providerRejected: true, paymentsEnabled: false };
    }
    if (!response.ok) throw new Error("Offline challenge signing was rejected");
    stage = "verificacao_criptografica";
    const result = z
      .object({
        method: z.literal("signMessage"),
        data: z.object({ signature: z.string(), encoding: z.literal("base64") }),
      })
      .parse(await response.json());
    const bytes = Buffer.from(result.data.signature, "base64");
    if (
      bytes.length !== 64 ||
      bytes.toString("base64") !== result.data.signature ||
      !(await verifySignature(
        await getPublicKeyFromAddress(address(current.walletAddress)),
        signatureBytes(bytes),
        message,
      ))
    )
      throw new Error("Invalid proof message signature");
    // No-op ownership update: verifies the delegated key cannot manage this resource.
    // Even if unexpectedly accepted, the existing owner is preserved; no authority is added.
    stage = "limite_de_autoridade";
    httpStatus = undefined;
    const ownerGuard = await authorized("PATCH", "", { owner_id: current.ownerQuorumId });
    httpStatus = ownerGuard.status;
    if (!(await isAuthorizationRejection(ownerGuard)))
      throw new Error("Owner guard was not proven; stop and review authority");
    return {
      delegation: "SCOPED",
      signatureVerified: true,
      ownerUpdateRejected: true,
      paymentsEnabled: false,
    };
  } catch {
    // Do not expose provider payloads, secrets or RPC URLs in CLI diagnostics.
    throw new OfflineProofError(stage, httpStatus);
  }
}
