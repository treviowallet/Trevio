import assert from "node:assert/strict";
import type { PrismaClient } from "../../src/generated/prisma/client.js";
import { openSecret } from "../../src/utils/secret-envelope.js";
import { invitationHash, invitationTokenContext } from "../../src/modules/invitations/service.js";
import { testEnvironment } from "./environment.js";

export async function pendingInvitationToken(
  prisma: PrismaClient,
  companyId: string,
  employeeId: string,
) {
  const invitation = await prisma.invitation.findFirstOrThrow({
    where: { companyId, employeeId, status: "PENDING" },
    orderBy: { createdAt: "desc" },
  });
  const outbox = await prisma.outboxMessage.findUniqueOrThrow({
    where: {
      companyId_kind_deduplicationKey: {
        companyId,
        kind: "INVITATION_DELIVERY",
        deduplicationKey: invitation.id,
      },
    },
  });
  const plaintext = openSecret(
    testEnvironment.TREASURY_KEY_ENCRYPTION_KEY,
    invitationTokenContext(companyId, employeeId, invitation.id),
    (outbox.payload as { encryptedEnvelope: unknown }).encryptedEnvelope,
  );
  try {
    const token = plaintext.toString();
    assert.equal(invitationHash(token), invitation.tokenHash);
    return { invitation, outbox, token };
  } finally {
    plaintext.fill(0);
  }
}
