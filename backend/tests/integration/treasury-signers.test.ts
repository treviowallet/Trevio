import assert from "node:assert/strict";
import { test } from "node:test";
import { createSignableMessage, getPublicKeyFromAddress } from "@solana/kit";
import { createDatabase } from "../../src/plugins/database.js";
import {
  createProtectedWallet,
  fundingSecretContext,
  signerResolver,
  treasurySecretContext,
  type ServerSigner,
} from "../../src/modules/treasuries/signers.js";
import { requireTestDatabase } from "../support/database.js";
import { testEnvironment } from "../support/environment.js";
import { companyFixture } from "../support/fixtures.js";

async function verifySigner(signer: ServerSigner) {
  assert(!("keyPair" in signer));
  const message = createSignableMessage("trevio signing test");
  const [signatures] = await signer.signMessages([message]);
  const signature = signatures[signer.address];
  assert.equal(signature.length, 64);
  assert(
    await crypto.subtle.verify(
      "Ed25519",
      await getPublicKeyFromAddress(signer.address),
      new Uint8Array(signature),
      new Uint8Array(message.content),
    ),
  );
  return signer.address;
}

test("server resolves only the scoped Treasury secret and independent funding source; imported signer produces valid Ed25519 signature", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  const a = await companyFixture(database.prisma);
  const b = await companyFixture(database.prisma);
  const context = treasurySecretContext(a.companyId, a.treasury.id, a.treasury.signerReference);
  const wallet = await createProtectedWallet(testEnvironment.TREASURY_KEY_ENCRYPTION_KEY, context);
  await database.prisma.$transaction(async (tx) => {
    await tx.treasury.update({
      where: { id: a.treasury.id },
      data: { walletAddress: wallet.walletAddress },
    });
    await tx.treasurySigner.update({
      where: { companyId_treasuryId: { companyId: a.companyId, treasuryId: a.treasury.id } },
      data: { encryptedEnvelope: wallet.encryptedEnvelope },
    });
  });
  const funding = await createProtectedWallet(
    testEnvironment.TREASURY_KEY_ENCRYPTION_KEY,
    fundingSecretContext(testEnvironment.SANDBOX_FUNDING_SIGNER_REFERENCE),
  );
  assert.notEqual(wallet.walletAddress, funding.walletAddress);
  let sourceReads = 0;
  const resolver = signerResolver(database.prisma, testEnvironment, {
    async load(reference) {
      sourceReads++;
      assert.equal(reference, testEnvironment.SANDBOX_FUNDING_SIGNER_REFERENCE);
      return funding;
    },
  });
  assert.equal(
    await resolver.withTreasury(a.companyId, a.treasury.id, verifySigner),
    wallet.walletAddress,
  );
  assert.equal(sourceReads, 0);
  await assert.rejects(resolver.withTreasury(b.companyId, a.treasury.id, verifySigner), {
    statusCode: 404,
  });
  assert.equal(await resolver.withFunding(verifySigner), funding.walletAddress);
  await assert.rejects(signerResolver(database.prisma, testEnvironment).withFunding(verifySigner), {
    code: "FUNDING_SIGNER_UNAVAILABLE",
  });
  // A funding-store adapter cannot substitute the Treasury ciphertext, even under its own reference.
  await assert.rejects(
    signerResolver(database.prisma, testEnvironment, {
      async load() {
        return wallet;
      },
    }).withFunding(verifySigner),
    { code: "SIGNER_UNAVAILABLE" },
  );
  await database.prisma.treasurySigner.update({
    where: { companyId_treasuryId: { companyId: a.companyId, treasuryId: a.treasury.id } },
    data: {
      encryptedEnvelope: { ...wallet.encryptedEnvelope, tag: Buffer.alloc(16).toString("base64") },
    },
  });
  await assert.rejects(resolver.withTreasury(a.companyId, a.treasury.id, verifySigner), {
    code: "SIGNER_UNAVAILABLE",
    message: "Signing service unavailable",
  });
});
