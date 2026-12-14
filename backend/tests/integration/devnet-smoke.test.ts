import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm, rmdir, access } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generateKeyPairSigner } from "@solana/kit";
import {
  createProtectedWallet,
  fundingSecretContext,
} from "../../src/modules/treasuries/signers.js";
import { DEVNET_GENESIS_HASH } from "../../src/gateways/solana/rpc.js";
import { createDatabase } from "../../src/plugins/database.js";
import { testEnvironment, testEnvironmentInput } from "../support/environment.js";
import { requireTestDatabase } from "../support/database.js";
import { companyFixture } from "../support/fixtures.js";
import { mintAccount } from "../support/solana.js";

test("smoke CLI blocks unfunded submission without journal, broadcast or database financial effects and caps test amount", async (t) => {
  const database = createDatabase({ ...testEnvironment, DATABASE_URL: requireTestDatabase() });
  t.after(() => database.close());
  const a = await companyFixture(database.prisma),
    recipient = await generateKeyPairSigner();
  await database.prisma.treasury.update({
    where: { id: a.treasury.id },
    data: { walletAddress: recipient.address, status: "ACTIVE" },
  });
  const directory = await mkdtemp(join(tmpdir(), "trevio-smoke-")),
    file = join(directory, "funding.json");
  t.after(async () => {
    await rm(file, { force: true });
    await rmdir(directory);
  });
  const funding = await createProtectedWallet(
    testEnvironment.TREASURY_KEY_ENCRYPTION_KEY,
    fundingSecretContext(testEnvironment.SANDBOX_FUNDING_SIGNER_REFERENCE),
  );
  await writeFile(
    file,
    JSON.stringify({ reference: testEnvironment.SANDBOX_FUNDING_SIGNER_REFERENCE, ...funding }),
  );
  const calls: string[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (part) => {
      body += part;
    });
    request.on("end", () => {
      const rpc = JSON.parse(body);
      calls.push(rpc.method);
      const result =
        rpc.method === "getGenesisHash"
          ? DEVNET_GENESIS_HASH
          : rpc.method === "getAccountInfo"
            ? {
                context: { slot: 125 },
                value: rpc.params[0] === testEnvironment.USDC_MINT ? mintAccount() : null,
              }
            : null;
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const location = server.address();
  if (!location || typeof location === "string") throw new Error();
  const port = location.port;
  async function run(amount: string) {
    return new Promise<{ code: number | null; output: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/smoke-devnet.mjs",
          "--treasury",
          a.treasury.id,
          "--amount",
          amount,
          "--submit",
        ],
        {
          env: {
            ...process.env,
            ...testEnvironmentInput,
            NODE_ENV: "development",
            DATABASE_URL: requireTestDatabase(),
            SANDBOX_FUNDING_SIGNER_FILE: file,
            SOLANA_RPC_URL: `http://127.0.0.1:${port}`,
          },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let output = "";
      child.stdout.on("data", (value) => {
        output += value;
      });
      child.on("error", reject);
      child.on("exit", (code) => resolve({ code, output }));
    });
  }
  const blocked = await run("0.000001");
  assert.equal(blocked.code, 2);
  assert.equal(JSON.parse(blocked.output).code, "INSUFFICIENT_USDC");
  assert.ok(!calls.includes("sendTransaction"));
  await assert.rejects(access(`.secrets/devnet-smoke-${a.treasury.id}-default.json`));
  const capped = await run("1");
  assert.equal(capped.code, 1);
  assert.equal(JSON.parse(capped.output).code, "SMOKE_AMOUNT_LIMIT");
  assert.equal(
    await database.prisma.blockchainTransaction.count({ where: { companyId: a.companyId } }),
    0,
  );
  assert.equal(
    await database.prisma.treasuryBalanceObservation.count({ where: { companyId: a.companyId } }),
    0,
  );
});
