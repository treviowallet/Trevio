import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { ApiError } from "../plugins/errors.js";

const base64 = (length: number) =>
  z.string().refine((value) => {
    const bytes = Buffer.from(value, "base64");
    return bytes.length === length && bytes.toString("base64") === value;
  });
const envelopeSchema = z.strictObject({
  version: z.literal(1),
  keyVersion: z.literal(1),
  nonce: base64(12),
  ciphertext: z.string().min(1),
  tag: base64(16),
});
export type SecretEnvelope = z.infer<typeof envelopeSchema>;

// An ordered tuple avoids ambiguous concatenation. Purpose prevents cross-use of secrets.
export type SecretContext = readonly [purpose: string, ...scope: string[]];
function aad(context: SecretContext): Buffer {
  return Buffer.from(JSON.stringify(["trevio-secret", 1, 1, ...context]));
}
function keyBytes(masterKey: string): Buffer {
  const key = Buffer.from(masterKey, "base64");
  if (key.length !== 32 || key.toString("base64") !== masterKey) {
    key.fill(0);
    throw new ApiError(503, "SIGNER_UNAVAILABLE", "Signing service unavailable");
  }
  return key;
}

export function sealSecret(
  masterKey: string,
  context: SecretContext,
  plaintext: Uint8Array,
): SecretEnvelope {
  const key = keyBytes(masterKey);
  try {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: 16 });
    cipher.setAAD(aad(context));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      version: 1,
      keyVersion: 1,
      nonce: nonce.toString("base64"),
      ciphertext: ciphertext.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
    };
  } finally {
    key.fill(0);
  }
}

// Callers must clear the returned buffer in finally; never put it in a DTO or log.
export function openSecret(masterKey: string, context: SecretContext, envelope: unknown): Buffer {
  const key = keyBytes(masterKey);
  let partial: Buffer | undefined;
  try {
    const value = envelopeSchema.parse(envelope);
    const ciphertext = Buffer.from(value.ciphertext, "base64");
    if (ciphertext.toString("base64") !== value.ciphertext) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(value.nonce, "base64"), {
      authTagLength: 16,
    });
    decipher.setAAD(aad(context));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    partial = decipher.update(ciphertext);
    return Buffer.concat([partial, decipher.final()]);
  } catch {
    // Authentication failures are intentionally indistinguishable; no crypto/SDK input leaks.
    throw new ApiError(503, "SIGNER_UNAVAILABLE", "Signing service unavailable");
  } finally {
    partial?.fill(0);
    key.fill(0);
  }
}
