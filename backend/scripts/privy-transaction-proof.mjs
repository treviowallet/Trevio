import "dotenv/config";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  generateKeyPairSigner,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import {
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
} from "@solana-program/token";
import { parseEnvironment } from "../src/config/env.ts";
import { controllerReferenceSchema } from "../src/gateways/privy-controller-proof.ts";
import { createPrivyIdentityGateway } from "../src/gateways/privy-identity.ts";
import { createPrivyWalletProofGateway } from "../src/gateways/privy-wallet-proof.ts";
import { createPrivyTransactionProofSigner } from "../src/gateways/privy-transaction-proof.ts";
import { validateTransactionProofPolicy } from "../src/gateways/privy-transaction-policy.ts";
import { createSolanaContext } from "../src/gateways/solana/rpc.ts";

// Only signTransaction and read RPCs. No broadcast, database writes or output bytes.
try {
  const { values } = parseArgs({ options: { wallet: { type: "string" } } });
  const env = parseEnvironment(process.env);
  if (env.NODE_ENV === "production" || env.SOLANA_NETWORK !== "devnet") throw new Error();
  const reference = controllerReferenceSchema.parse(
    JSON.parse(await readFile(".secrets/privy-proof-controller.json", "utf8")),
  );
  if (values.wallet !== reference.walletId || reference.appId !== env.PRIVY_APP_ID)
    throw new Error();
  await createPrivyIdentityGateway(env).verifyLink(reference.supabaseUserId, reference.privyUserId);
  const wallet = await createPrivyWalletProofGateway(env).wallet(
    reference.supabaseUserId,
    reference.privyUserId,
    false,
  );
  if (
    wallet.delegation !== "SCOPED_TRANSACTION" ||
    !wallet.policyId ||
    wallet.walletAddress !== reference.walletAddress ||
    wallet.ownerQuorumId !== reference.ownerQuorumId
  )
    throw new Error();
  const response = await fetch(`https://api.privy.io/v1/policies/${wallet.policyId}`, {
    redirect: "error",
    signal: AbortSignal.timeout(env.PRIVY_REQUEST_TIMEOUT_MS),
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.PRIVY_APP_ID}:${env.PRIVY_APP_SECRET}`).toString("base64")}`,
      "privy-app-id": env.PRIVY_APP_ID,
    },
  });
  if (!response.ok) throw new Error();
  const policy = validateTransactionProofPolicy(
    await response.json(),
    wallet.ownerQuorumId,
    wallet.walletAddress,
  );
  if (policy.expiresAt <= Math.floor(Date.now() / 1000)) throw new Error();
  const key = process.env.PRIVY_AUTHORIZATION_PRIVATE_KEY || process.env.PRIVY_WALLET_KEY;
  if (!key) throw new Error();
  const signer = createPrivyTransactionProofSigner(
    env,
    { id: wallet.walletId, address: wallet.walletAddress },
    key,
  );
  const context = createSolanaContext(env);
  await context.verify();
  const recipient = await generateKeyPairSigner();
  const source = await context.tokenAddress(address(wallet.walletAddress));
  const destination = await context.tokenAddress(recipient.address);
  for (const withAta of [false, true]) {
    const signal = AbortSignal.timeout(env.SOLANA_RPC_TIMEOUT_MS);
    const latest = await context.rpc
      .getLatestBlockhash({ commitment: "finalized" })
      .send({ abortSignal: signal });
    const instructions = [
      ...(withAta
        ? [
            getCreateAssociatedTokenIdempotentInstruction({
              payer: signer,
              ata: destination,
              owner: recipient.address,
              mint: context.mint,
            }),
          ]
        : []),
      getTransferCheckedInstruction({
        source,
        mint: context.mint,
        destination,
        authority: signer,
        amount: 1n,
        decimals: 6,
      }),
    ];
    const transaction = compileTransaction(
      pipe(
        createTransactionMessage({ version: 0 }),
        (message) => setTransactionMessageFeePayerSigner(signer, message),
        (message) => setTransactionMessageLifetimeUsingBlockhash(latest.value, message),
        (message) => appendTransactionMessageInstructions(instructions, message),
      ),
    );
    await signer.signTransactions([transaction], { abortSignal: signal });
  }
  console.log(
    JSON.stringify({
      proof: "devnet_transaction_sign_only",
      transferSignatureVerified: true,
      ataSignatureVerified: true,
      amountAtomic: "1",
      broadcast: false,
      paymentsEnabled: false,
    }),
  );
} catch {
  console.log(
    JSON.stringify({
      status: "BLOCKED",
      code: "TRANSACTION_PROOF_NOT_VERIFIED",
      broadcast: false,
      paymentsEnabled: false,
    }),
  );
  process.exitCode = 1;
}
