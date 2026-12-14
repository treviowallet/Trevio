import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { parseEnvironment } from "../src/config/env.ts";
import { createDatabase } from "../src/plugins/database.ts";
import { createFileFundingSignerSource } from "../src/gateways/funding-signer-source.ts";
import { withFundingSigner } from "../src/modules/treasuries/signers.ts";
import { createSolanaContext } from "../src/gateways/solana/rpc.ts";
import { createSolanaFundingGateway } from "../src/gateways/solana/funding.ts";
import { parseUsdc, formatUsdc } from "../src/utils/money.ts";
import { ApiError } from "../src/plugins/errors.ts";

let database;
const emit = (value) => process.stdout.write(JSON.stringify(value) + "\n");
try {
  const args = process.argv.slice(2),
    allowed = new Set(["--treasury", "--amount", "--case", "--submit"]),
    options = {};
  for (let i = 0; i < args.length; i++) {
    if (!allowed.has(args[i]) || options[args[i]] !== undefined) throw new Error();
    options[args[i]] = args[i] === "--submit" ? true : args[++i];
  }
  const treasuryId = z.uuid().parse(options["--treasury"]);
  const caseId = z
    .string()
    .regex(/^[a-z0-9_-]{1,40}$/)
    .parse(options["--case"] ?? "default");
  const amountAtomic = parseUsdc(options["--amount"] ?? "0.000001");
  if (amountAtomic > 10000n)
    throw new ApiError(400, "SMOKE_AMOUNT_LIMIT", "Smoke amount exceeds 0.01 USDC");
  const env = parseEnvironment(process.env);
  if (env.NODE_ENV !== "development")
    throw new ApiError(400, "DEVELOPMENT_REQUIRED", "Development is required");
  database = createDatabase(env);
  const treasury = await database.prisma.treasury.findFirst({
    where: { id: treasuryId, status: "ACTIVE", network: "devnet", tokenMint: env.USDC_MINT },
  });
  if (!treasury) throw new ApiError(409, "TREASURY_NOT_OPERATIONAL", "Treasury is not operational");
  const source = createFileFundingSignerSource(env),
    context = createSolanaContext(env),
    gateway = createSolanaFundingGateway(env, source, context),
    signal = AbortSignal.timeout(20000);
  const fundingAddress = await withFundingSigner(env, source, async (signer) => signer.address);
  if (fundingAddress === treasury.walletAddress)
    throw new ApiError(409, "FUNDING_SOURCE_CONFLICT", "Funding source must be distinct");
  const metadata = {
    network: "devnet",
    sourceWalletAddress: fundingAddress,
    destinationWalletAddress: treasury.walletAddress,
    amount: formatUsdc(amountAtomic),
  };
  const file = `.secrets/devnet-smoke-${treasuryId}-${caseId}.json`;
  let attempt;
  try {
    attempt = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new ApiError(
        409,
        "SMOKE_JOURNAL_INVALID",
        "Preserve and inspect the existing smoke journal",
      );
  }
  if (attempt) {
    attempt.amountAtomic = BigInt(attempt.amountAtomic);
    attempt.lastValidBlockHeight = BigInt(attempt.lastValidBlockHeight);
    if (
      attempt.network !== "devnet" ||
      attempt.sourceWalletAddress !== fundingAddress ||
      attempt.destinationWalletAddress !== treasury.walletAddress ||
      attempt.amountAtomic !== amountAtomic ||
      attempt.tokenMint !== env.USDC_MINT
    )
      throw new ApiError(409, "SMOKE_JOURNAL_CONFLICT", "Use the original smoke parameters");
    const outcome = await gateway.getTransferStatus(attempt, signal);
    if (outcome.status === "FINALIZED") {
      const balance = await context.operation(async (current) => {
        const mintSlot = await context.verifyEnvironment(current);
        return context.tokenWallet(
          treasury.walletAddress,
          current,
          outcome.slot > mintSlot ? outcome.slot : mintSlot,
        );
      }, signal);
      emit({
        ...metadata,
        status: "FINALIZED",
        signature: attempt.signature,
        slot: outcome.slot.toString(),
        destinationUsdc: formatUsdc(balance.amountAtomic),
      });
    } else if (!options["--submit"] || outcome.status !== "PENDING") {
      emit({ ...metadata, status: outcome.status, signature: attempt.signature });
    } else {
      await gateway.broadcast(attempt, signal);
      emit({ ...metadata, status: "PENDING", signature: attempt.signature });
    }
  } else {
    const balance = await context.inspectWallet(fundingAddress, signal);
    if (balance.amountAtomic < amountAtomic) {
      emit({
        ...metadata,
        status: "BLOCKED",
        code: "INSUFFICIENT_USDC",
        sourceUsdc: formatUsdc(balance.amountAtomic),
      });
      process.exitCode = 2;
    } else if (!options["--submit"])
      emit({
        ...metadata,
        status: "READY",
        sourceUsdc: formatUsdc(balance.amountAtomic),
        submissionEnabled: false,
      });
    else {
      attempt = await withFundingSigner(env, source, (signer) =>
        gateway.prepareTransfer(
          {
            network: "devnet",
            tokenMint: env.USDC_MINT,
            sourceWalletAddress: fundingAddress,
            destinationWalletAddress: treasury.walletAddress,
            amountAtomic,
          },
          signer,
          signal,
        ),
      );
      await mkdir(".secrets", { recursive: true });
      // Exclusive durable journal precedes broadcast. Reentry never discards a
      // possibly sent signature, and never automatically creates another attempt.
      await writeFile(
        file,
        JSON.stringify(attempt, (_, v) => (typeof v === "bigint" ? v.toString() : v)) + "\n",
        { flag: "wx", mode: 0o600, flush: true },
      );
      await gateway.broadcast(attempt, signal);
      emit({ ...metadata, status: "PENDING", signature: attempt.signature });
    }
  }
} catch (error) {
  emit({
    status: "BLOCKED",
    code: error instanceof ApiError ? error.code : "SMOKE_CONFIGURATION_REQUIRED",
  });
  process.exitCode = 1;
} finally {
  await database?.close();
}
