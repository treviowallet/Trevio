import "dotenv/config";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseEnvironment } from "../src/config/env.ts";
import { createDatabase } from "../src/plugins/database.ts";

// Local operator backup only. Never print credentials or decrypted private keys.
let database;
try {
  const env = parseEnvironment(process.env);
  if (env.NODE_ENV !== "development") throw new Error();
  database = createDatabase(env);
  const [
    companies,
    memberships,
    treasuries,
    signers,
    transactions,
    expenses,
    reservations,
    paymentJobs,
    topupOrders,
  ] = await Promise.all([
    database.prisma.company.findMany(),
    database.prisma.membership.findMany(),
    database.prisma.treasury.findMany(),
    database.prisma.treasurySigner.findMany(),
    database.prisma.blockchainTransaction.findMany({
      select: {
        id: true,
        companyId: true,
        treasuryId: true,
        kind: true,
        network: true,
        signature: true,
        instructionIndex: true,
        sourceWalletAddress: true,
        destinationWalletAddress: true,
        amountAtomic: true,
        status: true,
        slot: true,
        expenseId: true,
        topUpOrderId: true,
        signedTransaction: true,
        recentBlockhash: true,
        lastValidBlockHeight: true,
        sourceTokenAccountAddress: true,
        destinationTokenAccountAddress: true,
        failureCode: true,
        submittedAt: true,
        finalizedAt: true,
      },
    }),
    database.prisma.expense.findMany(),
    database.prisma.expenseReservation.findMany(),
    database.prisma.paymentJob.findMany(),
    database.prisma.topUpOrder.findMany(),
  ]);
  const secretFiles = {};
  for (const name of await readdir(".secrets")) {
    if (!name.endsWith(".json") || name.startsWith("development-backup-")) continue;
    secretFiles[name] = JSON.parse(await readFile(`.secrets/${name}`, "utf8"));
  }
  const documents = {};
  for (const name of [
    "solana.md",
    "solana-funding-smoke.md",
    "manual-development.md",
    "topups.md",
    "reporting.md",
    "operations.md",
    "validation-2026-10-09.md",
    "e2e-development.md",
    "data-api-test.md",
  ]) {
    const text = await readFile(`docs/${name}`, "utf8");
    documents[name] = {
      sha256: createHash("sha256").update(text).digest("hex"),
      text,
    };
  }
  const connectionCredentials = {};
  for (const name of ["DATABASE_URL", "DIRECT_DATABASE_URL"]) {
    if (!env[name]) continue;
    const url = new URL(env[name]);
    connectionCredentials[name] = {
      host: url.hostname,
      port: url.port,
      database: url.pathname.slice(1),
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    };
  }
  const generatedAt = new Date().toISOString();
  const target = `.secrets/development-backup-${generatedAt.replace(/[:.]/g, "-")}.json`;
  const backup = {
    generatedAt,
    description:
      "Backup privado do desenvolvimento Trevio. Não publicar, versionar ou servir por HTTP.",
    notes: [
      "environment contém senhas/URLs/chaves efetivamente usadas pela API; sourceEnvFile preserva o .env local original.",
      "As wallets não têm senha de login. Preserve seus envelopes e TREASURY_KEY_ENCRYPTION_KEY juntos em armazenamento seguro para recuperação.",
      "Senhas de usuários Supabase Auth não são recuperáveis pela API. As senhas informadas pelo usuário são preservadas em secretFiles/supabase-users.json quando esse arquivo existe; nenhuma senha é inventada ou redefinida.",
      "Journals preservam assinaturas e bytes já preparados; não os apague para repetir operações possivelmente enviadas.",
      "Este inventário de credenciais e wallets não substitui um backup completo do PostgreSQL.",
    ],
    environment: env,
    sourceEnvFile: await readFile(".env", "utf8"),
    connectionCredentials,
    companies,
    memberships,
    treasuries,
    signers,
    transactions,
    expenses,
    reservations,
    paymentJobs,
    topupOrders,
    secretFiles,
    integrationTestCredentials: await readFile(".secrets/integration-supabase.env", "utf8").catch(
      () => null,
    ),
    documents,
  };
  await mkdir(".secrets", { recursive: true });
  await writeFile(
    target,
    JSON.stringify(backup, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n",
    {
      flag: "wx",
      mode: 0o600,
      flush: true,
    },
  );
  console.log(
    JSON.stringify({
      status: "SAVED",
      file: target,
      treasuries: treasuries.length,
      transactions: transactions.length,
    }),
  );
} catch {
  console.log(JSON.stringify({ status: "FAILED", code: "DEVELOPMENT_BACKUP_FAILED" }));
  process.exitCode = 1;
} finally {
  await database?.close();
}
