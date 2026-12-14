import { createConnection, isIP, type Socket } from "node:net";
import { connect as connectTls } from "node:tls";
import { createTransport, type SendMailOptions, type SMTPTransportOptions } from "nodemailer";
import type { Environment } from "../config/env.js";
import { ApiError } from "../plugins/errors.js";

export type InvitationMail = {
  invitationId: string;
  employeeName: string;
  companyName: string;
  email: string;
  token: string;
};
export interface InvitationMailer {
  send(mail: InvitationMail, signal: AbortSignal): Promise<void>;
}
export type SmtpMessage = { id: string; email: string; subject: string; text: string };
export interface SmtpMailer {
  send(mail: SmtpMessage, signal: AbortSignal): Promise<void>;
}
export interface MailTransport {
  sendMail(message: SendMailOptions): Promise<{ accepted: string[]; rejected: string[] }>;
  close(): void;
}
export type MailTransportFactory = (options: SMTPTransportOptions) => MailTransport;
export function invitationLink(frontendUrl: string, token: string) {
  const link = new URL("/invitations/accept", frontendUrl);
  link.hash = `token=${encodeURIComponent(token)}`;
  return link.toString();
}

export function createInvitationMailer(
  env: Environment,
  factory: MailTransportFactory = (options) => createTransport(options),
): InvitationMailer {
  const smtp = createSmtpMailer(env, factory);
  return {
    async send(mail, signal) {
      const link = invitationLink(env.FRONTEND_URL, mail.token);
      await smtp.send(
        {
          id: `invitation-${mail.invitationId}`,
          email: mail.email,
          subject: "Convite para Trevio",
          text: `${mail.employeeName}, você recebeu um convite para ${mail.companyName} no Trevio.\n\nSe ainda não tem conta, cadastre email e senha na Trevio usando ${mail.email}. Confirme esse endereço quando solicitado e faça login por email e senha com o email convidado.\n\nDepois de autenticar com o email verificado, aceite o convite pelo link:\n${link}\n\nEste convite expira. Receber ou abrir o link não concede acesso; a Membership só é criada após o aceite autenticado.`,
        },
        signal,
      );
    },
  };
}

export function createSmtpMailer(
  env: Environment,
  factory: MailTransportFactory = (options) => createTransport(options),
): SmtpMailer {
  return {
    async send(mail, signal) {
      if (!env.SMTP_HOST || !env.INVITATION_FROM)
        throw new ApiError(503, "SMTP_UNAVAILABLE", "Invitation delivery is not configured");
      signal.throwIfAborted();
      let socket: Socket | undefined;
      const abort = () => socket?.destroy(new Error("SMTP deadline exceeded"));
      signal.addEventListener("abort", abort, { once: true });
      const timeout = Math.min(10000, env.WORKER_BUDGET_MS);
      const transport = factory({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        requireTLS: true,
        tls: { rejectUnauthorized: true },
        ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}),
        pool: false,
        logger: false,
        debug: false,
        disableFileAccess: true,
        disableUrlAccess: true,
        connectionTimeout: timeout,
        greetingTimeout: timeout,
        socketTimeout: timeout,
        dnsTimeout: timeout,
        // Own the underlying socket so an absolute round deadline cancels active SMTP,
        // not just a Promise.race that leaves the send running in a frozen function.
        getSocket(_options, callback) {
          if (signal.aborted) {
            callback(new Error("SMTP deadline exceeded"));
            return;
          }
          const secure = env.SMTP_PORT === 465;
          const connection = secure
            ? connectTls({
                host: env.SMTP_HOST!,
                port: env.SMTP_PORT,
                ...(isIP(env.SMTP_HOST!) ? {} : { servername: env.SMTP_HOST! }),
                rejectUnauthorized: true,
              })
            : createConnection({ host: env.SMTP_HOST!, port: env.SMTP_PORT });
          socket = connection;
          let settled = false;
          const fail = (error: Error) => {
            if (!settled) {
              settled = true;
              callback(error);
            }
          };
          connection.once("error", fail);
          connection.once(secure ? "secureConnect" : "connect", () => {
            if (settled) return;
            settled = true;
            callback(null, { connection, secured: secure });
          });
          if (signal.aborted) abort();
        },
      });
      try {
        const result = await transport.sendMail({
          from: env.INVITATION_FROM,
          to: mail.email,
          subject: mail.subject,
          messageId: `<${mail.id}@trevio.invalid>`,
          text: mail.text,
          disableFileAccess: true,
          disableUrlAccess: true,
        });
        if (
          signal.aborted ||
          result.rejected.length ||
          !result.accepted.some((email) => email.toLowerCase() === mail.email.toLowerCase())
        )
          throw new Error();
      } catch {
        throw new ApiError(503, "SMTP_DELIVERY_PENDING", "Invitation delivery will be retried");
      } finally {
        signal.removeEventListener("abort", abort);
        socket?.destroy();
        transport.close();
      }
    },
  };
}
