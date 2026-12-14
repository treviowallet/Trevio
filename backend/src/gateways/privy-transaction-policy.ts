import { isDeepStrictEqual } from "node:util";
import { isAddress } from "@solana/kit";
import { TOKEN_PROGRAM_ADDRESS, ASSOCIATED_TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { z } from "zod";
import { DEVNET_USDC_MINT } from "../config/solana-network.js";
import { ApiError } from "../plugins/errors.js";

// Candidate for the isolated sign-only proof. No remote calls or wallet changes.
// The one-byte ATA discriminator is explicit; never allow the whole ATA program.
const ataIdl = {
  instructions: [
    {
      name: "create_idempotent",
      discriminator: [1],
      accounts: ["payer", "ata", "owner", "mint", "system_program", "token_program"].map(
        (name) => ({ name }),
      ),
      args: [],
    },
  ],
};
const fail = () =>
  new ApiError(
    403,
    "PRIVY_PROOF_CONTROL_UNVERIFIED",
    "Restricted transaction policy could not be verified",
  );
export function transactionProofRules(walletAddress: string, startsAt: number) {
  if (
    !isAddress(walletAddress) ||
    !Number.isSafeInteger(startsAt) ||
    !Number.isSafeInteger(startsAt + 900) ||
    startsAt < 0 ||
    startsAt % 300 !== 0
  )
    throw fail();
  const time = [
    {
      field_source: "system",
      field: "current_unix_timestamp",
      operator: "gte",
      value: String(startsAt),
    },
    {
      field_source: "system",
      field: "current_unix_timestamp",
      operator: "lt",
      value: String(startsAt + 900),
    },
  ];
  const token = (field: string, value: string) => ({
    field_source: "solana_token_program_instruction",
    field,
    operator: "eq",
    value,
  });
  const ata = (field: string, value: string) => ({
    field_source: "solana_instruction_data",
    idl: ataIdl,
    field,
    operator: "eq",
    value,
  });
  return [
    {
      name: "Prova USDC um atomico sem envio",
      method: "signTransaction",
      action: "ALLOW",
      conditions: [
        {
          field_source: "solana_program_instruction",
          field: "programId",
          operator: "eq",
          value: TOKEN_PROGRAM_ADDRESS,
        },
        token("instructionName", "TransferChecked"),
        token("TransferChecked.mint", DEVNET_USDC_MINT),
        token("TransferChecked.authority", walletAddress),
        token("TransferChecked.amount", "1"),
        ...time,
      ],
    },
    {
      name: "Prova criacao ATA idempotente USDC",
      method: "signTransaction",
      action: "ALLOW",
      conditions: [
        {
          field_source: "solana_program_instruction",
          field: "programId",
          operator: "eq",
          value: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
        },
        ata("instruction_name", "create_idempotent"),
        ata("create_idempotent.accounts.payer", walletAddress),
        ata("create_idempotent.accounts.mint", DEVNET_USDC_MINT),
        ata("create_idempotent.accounts.system_program", SYSTEM_PROGRAM_ADDRESS),
        ata("create_idempotent.accounts.token_program", TOKEN_PROGRAM_ADDRESS),
        ...time,
      ],
    },
  ];
}
export function validateTransactionProofPolicy(
  data: unknown,
  ownerId: string,
  walletAddress: string,
) {
  const parsed = z
    .object({
      id: z.string().regex(/^[a-zA-Z0-9_-]{8,128}$/),
      owner_id: z.literal(ownerId),
      version: z.literal("1.0"),
      chain_type: z.literal("solana"),
      rules: z
        .array(
          z.strictObject({
            id: z
              .string()
              .regex(/^[a-zA-Z0-9_-]{1,128}$/)
              .optional(),
            name: z.string(),
            method: z.literal("signTransaction"),
            action: z.literal("ALLOW"),
            conditions: z.array(
              z.looseObject({
                field_source: z.string(),
                field: z.string(),
                operator: z.string(),
                value: z.unknown(),
              }),
            ),
          }),
        )
        .length(2),
    })
    .safeParse(data);
  if (!parsed.success) throw fail();
  // Privy assigns IDs to rules. Only this known metadata is excluded; unknown
  // rule/condition properties and every permission-bearing field stay checked.
  const rules = parsed.data.rules.map((rule) => {
    const canonical = { ...rule };
    delete canonical.id;
    return canonical;
  });
  const rawStart = rules[0].conditions.find(
    (c) => c.field_source === "system" && c.field === "current_unix_timestamp",
  )?.value;
  if (typeof rawStart !== "string" || !/^\d+$/.test(rawStart)) throw fail();
  const startsAt = Number(rawStart);
  if (!isDeepStrictEqual(rules, transactionProofRules(walletAddress, startsAt))) throw fail();
  return { policyId: parsed.data.id, expiresAt: startsAt + 900 };
}
