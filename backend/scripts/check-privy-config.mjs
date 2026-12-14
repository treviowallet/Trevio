import "dotenv/config";
import { createPrivateKey, createPublicKey } from "node:crypto";

// Read-only. Never exports key bytes, provider bodies or credentials to the console.
async function get(path) {
  const response = await fetch(`https://api.privy.io/v1/${path}`, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${process.env.PRIVY_APP_ID}:${process.env.PRIVY_APP_SECRET}`).toString("base64")}`,
      "privy-app-id": process.env.PRIVY_APP_ID,
    },
  });
  return response;
}
function authorizationKey(value) {
  const raw = value.replace(/^wallet-auth:/, "");
  for (const input of [
    raw,
    { key: Buffer.from(raw, "base64"), format: "der", type: "pkcs8" },
    { key: Buffer.from(raw, "base64"), format: "der", type: "sec1" },
  ]) {
    try {
      const key = createPrivateKey(input);
      if (key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1")
        return key;
    } catch {
      /* Try the next supported encoding; never log the input. */
    }
  }
  throw new Error();
}
try {
  if (
    !/^[a-zA-Z0-9_-]{8,128}$/.test(process.env.PRIVY_APP_ID ?? "") ||
    !process.env.PRIVY_APP_SECRET
  )
    throw new Error();
  const users = await get("users?limit=1");
  console.log(
    JSON.stringify({ check: "app_credentials", accepted: users.ok, status: users.status }),
  );
  await users.body?.cancel();
  if (!users.ok) throw new Error();
  const quorumId = process.env.PRIVY_SIGNER_QUORUM_ID ?? process.env.PRIVY_WALLET_ID;
  const privateKey = process.env.PRIVY_AUTHORIZATION_PRIVATE_KEY ?? process.env.PRIVY_WALLET_KEY;
  if (!quorumId || !privateKey) {
    console.log(JSON.stringify({ check: "signer_quorum", configured: false }));
    process.exitCode = 1;
  } else {
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(quorumId)) throw new Error();
    const key = authorizationKey(privateKey);
    const response = await get(`key_quorums/${encodeURIComponent(quorumId)}`);
    if (!response.ok) {
      console.log(
        JSON.stringify({ check: "signer_quorum", status: response.status, verified: false }),
      );
      await response.body?.cancel();
      process.exitCode = 1;
    } else {
      const quorum = await response.json();
      const expected = createPublicKey(key).export({ format: "der", type: "spki" });
      const matches =
        Array.isArray(quorum.authorization_keys) &&
        quorum.authorization_keys.some((entry) => {
          try {
            const actual = createPublicKey({
              key: Buffer.from(entry.public_key, "base64"),
              format: "der",
              type: "spki",
            }).export({ format: "der", type: "spki" });
            return expected.equals(actual);
          } catch {
            return false;
          }
        });
      const singleKey =
        quorum.id === quorumId &&
        quorum.authorization_threshold === 1 &&
        quorum.authorization_keys?.length === 1 &&
        !quorum.user_ids?.length &&
        !quorum.key_quorum_ids?.length;
      console.log(
        JSON.stringify({
          check: "signer_quorum",
          publicKeyMatches: matches,
          singleKeyQuorum: singleKey,
          legacyVariableNames: !process.env.PRIVY_SIGNER_QUORUM_ID,
        }),
      );
      if (!matches || !singleKey) process.exitCode = 1;
    }
  }
} catch {
  process.stderr.write(
    "Não foi possível verificar a configuração Privy. Nenhuma autoridade foi criada ou alterada.\n",
  );
  process.exitCode = 1;
}
