import assert from "node:assert/strict";
import { createServer, type Socket } from "node:net";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import {
  createInvitationMailer,
  invitationLink,
  type InvitationMail,
} from "../../src/gateways/invitation-mail.js";
import { testEnvironment } from "../support/environment.js";

const mail: InvitationMail = {
  invitationId: randomUUID(),
  employeeName: "Employee",
  companyName: "Company",
  email: "employee@example.test",
  token: "T".repeat(43),
};
test("SMTP transport uses TLS, disables content logs, closes after send and carries the invitation token only in the frontend fragment", async () => {
  const env = {
    ...testEnvironment,
    SMTP_HOST: "smtp.example.test",
    SMTP_PORT: 465,
    INVITATION_FROM: "invite@example.test",
  };
  let closed = 0;
  const gateway = createInvitationMailer(env, (options) => {
    assert.equal(options.secure, true);
    assert.equal(options.requireTLS, true);
    assert.equal(options.tls?.rejectUnauthorized, true);
    assert.equal(options.pool, false);
    assert.equal(options.debug, false);
    assert.equal(options.logger, false);
    assert(options.getSocket);
    return {
      async sendMail(message) {
        assert.equal(message.to, mail.email);
        assert.equal(message.messageId, `<invitation-${mail.invitationId}@trevio.invalid>`);
        assert.equal(typeof message.text, "string");
        assert((message.text as string).includes(invitationLink(env.FRONTEND_URL, mail.token)));
        assert.match(message.text as string, /cadastre email e senha na Trevio/);
        assert.ok(!(message.text as string).includes("no Supabase"));
        assert.match(message.text as string, /Confirme esse endereço/);
        assert.match(message.text as string, /faça login por email e senha/);
        assert.ok((message.text as string).includes(mail.email));
        assert.match(message.text as string, /Receber ou abrir o link não concede acesso/);
        assert.ok(!(message.text as string).includes("Google"));
        return { accepted: [mail.email], rejected: [] };
      },
      close() {
        closed++;
      },
    };
  });
  await gateway.send(mail, new AbortController().signal);
  assert.equal(closed, 1);
  const link = new URL(invitationLink(env.FRONTEND_URL, mail.token));
  assert.equal(link.pathname, "/invitations/accept");
  assert.equal(link.search, "");
  assert.equal(link.hash, `#token=${mail.token}`);
  await assert.rejects(
    createInvitationMailer(testEnvironment).send(mail, new AbortController().signal),
    { code: "SMTP_UNAVAILABLE" },
  );
});

test(
  "absolute SMTP cancellation terminates an active local connection and awaits failure without a continuing send",
  { timeout: 3000 },
  async (t) => {
    const sockets = new Set<Socket>();
    let connected!: () => void;
    const connection = new Promise<void>((resolve) => {
      connected = resolve;
    });
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
      connected();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const address = server.address();
    assert(address && typeof address !== "string");
    const env = {
      ...testEnvironment,
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: address.port,
      INVITATION_FROM: "invite@example.test",
    };
    const controller = new AbortController();
    const sending = createInvitationMailer(env).send(mail, controller.signal);
    const rejected = assert.rejects(sending, {
      code: "SMTP_DELIVERY_PENDING",
      message: "Invitation delivery will be retried",
    });
    await connection;
    controller.abort();
    await rejected;
    // The fake socket never sends a banner and cannot deliver mail to a recipient.
  },
);
