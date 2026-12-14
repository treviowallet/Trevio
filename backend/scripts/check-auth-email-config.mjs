import "dotenv/config";
import nodemailer from "nodemailer";
import { parseEnvironment } from "../src/config/env.ts";

// Read-only diagnostics. SMTP verify authenticates but never sends mail.
try {
  const env = parseEnvironment(process.env);
  let confirmationRequired = false;
  let settingsVerified = false;
  try {
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (response.ok) {
      const settings = await response.json();
      settingsVerified = typeof settings.mailer_autoconfirm === "boolean";
      confirmationRequired = settings.mailer_autoconfirm === false;
    }
  } catch {
    /* Never print URLs, keys or provider diagnostics. */
  }
  let smtpAuthenticated = false;
  let smtpFailure = "SMTP_NOT_CONFIGURED";
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD) {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      requireTLS: true,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 8000,
      logger: false,
      debug: false,
    });
    try {
      await transport.verify();
      smtpAuthenticated = true;
      smtpFailure = null;
    } catch (error) {
      smtpFailure = error?.code === "EAUTH" ? "SMTP_AUTH_REJECTED" : "SMTP_UNAVAILABLE";
    } finally {
      transport.close();
    }
  }
  console.log(
    JSON.stringify({
      settingsVerified,
      confirmationRequired,
      smtpAuthenticated,
      smtpFailure,
      emailSent: false,
    }),
  );
  if (!settingsVerified || !confirmationRequired || !smtpAuthenticated) process.exitCode = 1;
} catch {
  process.stderr.write(
    "Não foi possível verificar a configuração local de Auth/email. Nenhum email foi enviado.\n",
  );
  process.exitCode = 1;
}
