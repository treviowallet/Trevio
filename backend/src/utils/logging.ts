// Keep secrets out of structured diagnostics as well as HTTP bodies.
const secretFields = [
  "token",
  "secret",
  "signedTransaction",
  "encryptedEnvelope",
  "signerReference",
  "privateKey",
  "masterKey",
  "email",
  "password",
  "access_token",
  "refresh_token",
  "DATABASE_URL",
  "DIRECT_DATABASE_URL",
  "OPERATOR_DATABASE_URL",
  "BREVO_API_KEY",
  "SUPABASE_SECRET_KEY",
  "PRIVY_APP_SECRET",
  "PRIVY_WALLET_KEY",
  "PRIVY_AUTHORIZATION_PRIVATE_KEY",
  "WORKER_SECRET",
  "TREASURY_KEY_ENCRYPTION_KEY",
  "PIX_SANDBOX_EVENT_SECRET",
  "SMTP_PASSWORD",
];
export function loggerOptions(level: string) {
  return {
    level,
    redact: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.body",
      "res.body",
      ...secretFields.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]),
    ],
  };
}
