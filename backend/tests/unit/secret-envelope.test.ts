import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import { openSecret, sealSecret } from "../../src/utils/secret-envelope.js";
import {
  fundingSecretContext,
  treasurySecretContext,
} from "../../src/modules/treasuries/signers.js";

test("AES-GCM rejects altered envelope, scope, purpose, reference and encryption key", () => {
  const key = randomBytes(32).toString("base64");
  const seed = randomBytes(32);
  const context = treasurySecretContext("company", "treasury", "reference");
  const envelope = sealSecret(key, context, seed);
  const opened = openSecret(key, context, envelope);
  assert.deepEqual(opened, seed);
  opened.fill(0);
  assert.notEqual(sealSecret(key, context, seed).nonce, envelope.nonce);
  for (const changed of [
    { ...envelope, version: 2 },
    { ...envelope, keyVersion: 2 },
    { ...envelope, tag: randomBytes(16).toString("base64") },
    { ...envelope, nonce: randomBytes(12).toString("base64") },
    { ...envelope, ciphertext: randomBytes(32).toString("base64") },
    { ...envelope, extra: "field" },
  ])
    assert.throws(() => openSecret(key, context, changed), { code: "SIGNER_UNAVAILABLE" });
  for (const changed of [
    treasurySecretContext("other", "treasury", "reference"),
    treasurySecretContext("company", "other", "reference"),
    treasurySecretContext("company", "treasury", "other"),
    fundingSecretContext("reference"),
  ])
    assert.throws(() => openSecret(key, changed, envelope), { code: "SIGNER_UNAVAILABLE" });
  assert.throws(() => openSecret(randomBytes(32).toString("base64"), context, envelope), {
    code: "SIGNER_UNAVAILABLE",
  });
  assert(!JSON.stringify(envelope).includes(seed.toString("base64")));
  seed.fill(0);
});
