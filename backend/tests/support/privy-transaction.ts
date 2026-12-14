import assert from "node:assert/strict";
import {
  getTransactionDecoder,
  getTransactionEncoder,
  signatureBytes,
  type KeyPairSigner,
} from "@solana/kit";

export function transactionProvider(signer: KeyPairSigner) {
  const calls: string[] = [];
  let mode: "normal" | "tamper" | "corrupt" | "error" | "timeout" | "base64" = "normal";
  const transport: typeof fetch = async (input, init) => {
    calls.push(String(input));
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert(new Headers(init?.headers).has("privy-authorization-signature"));
    const body = JSON.parse(String(init?.body));
    assert.equal(body.method, "signTransaction");
    assert.equal(body.params.encoding, "base64");
    if (mode === "error")
      return Response.json({ error: "secret-provider-sentinel" }, { status: 500 });
    if (mode === "timeout") {
      await new Promise<void>((_, reject) => {
        init!.signal!.addEventListener(
          "abort",
          () => reject(new Error("secret-provider-sentinel")),
          { once: true },
        );
      });
      throw new Error("unreachable");
    }
    const requestedWire = Buffer.from(body.params.transaction, "base64");
    if (mode === "tamper") requestedWire[requestedWire.length - 1] ^= 1;
    const unsigned = getTransactionDecoder().decode(requestedWire);
    const messageBytes = unsigned.messageBytes;
    const signature =
      mode === "corrupt"
        ? signatureBytes(new Uint8Array(64))
        : signatureBytes(
            new Uint8Array(
              await crypto.subtle.sign(
                "Ed25519",
                signer.keyPair.privateKey,
                Uint8Array.from(messageBytes),
              ),
            ),
          );
    const wire = getTransactionEncoder().encode({
      ...unsigned,
      messageBytes,
      signatures: { [signer.address]: signature },
    });
    return Response.json({
      method: "signTransaction",
      data: {
        signed_transaction: Buffer.from(wire).toString("base64") + (mode === "base64" ? "!" : ""),
        encoding: "base64",
      },
    });
  };
  return {
    transport,
    calls,
    setMode(value: typeof mode) {
      mode = value;
    },
  };
}
