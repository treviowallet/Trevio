import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSigner } from "@solana/kit";
import {
  transactionProofRules,
  validateTransactionProofPolicy,
} from "../../src/gateways/privy-transaction-policy.js";

type TestPolicy = {
  id: string;
  owner_id: string;
  version: string;
  chain_type: string;
  rules: {
    name: string;
    method: string;
    action: string;
    conditions: {
      field_source: string;
      field: string;
      operator: string;
      value: string;
      idl?: { instructions: { discriminator: number[] }[] };
    }[];
  }[];
};
test("transaction proof rejects broad rules, other mint/authority, export/send methods and ATA instruction changes", async () => {
  const wallet = await generateKeyPairSigner();
  const policy: TestPolicy = {
    id: "transaction-policy-0001",
    owner_id: "owner-0001",
    version: "1.0",
    chain_type: "solana",
    rules: transactionProofRules(wallet.address, 1800000000),
  };
  assert.deepEqual(validateTransactionProofPolicy(policy, policy.owner_id, wallet.address), {
    policyId: policy.id,
    expiresAt: 1800000900,
  });
  for (const mutate of [
    (p) => p.rules.push({ name: "broad", method: "*", action: "ALLOW", conditions: [] }),
    (p) => p.rules[0].conditions.pop(),
    (p) =>
      (p.rules[0].conditions.find((c) => c.field === "TransferChecked.mint")!.value =
        wallet.address),
    (p) => (p.rules[0].conditions.find((c) => c.field === "TransferChecked.amount")!.value = "2"),
    (p) => (p.rules[0].method = "signAndSendTransaction"),
    (p) => (p.rules[0].method = "exportPrivateKey"),
    (p) => (p.rules[1].conditions.find((c) => c.idl)!.idl!.instructions[0].discriminator[0] = 0),
  ] as ((policy: TestPolicy) => void)[]) {
    const changed = structuredClone(policy);
    mutate(changed);
    assert.throws(() => validateTransactionProofPolicy(changed, policy.owner_id, wallet.address));
  }
  assert.throws(() => validateTransactionProofPolicy(policy, "different-owner", wallet.address));
});

test("provider rule IDs are metadata but unknown flags, conditions and malformed values remain refused", async () => {
  const wallet = await generateKeyPairSigner();
  const policy = {
    id: "transaction-policy-0001",
    owner_id: "owner-0001",
    version: "1.0",
    chain_type: "solana",
    rules: transactionProofRules(wallet.address, 1800000000).map((rule, i) => ({
      ...rule,
      id: `provider-rule-${i}`,
    })),
  };
  assert.equal(
    validateTransactionProofPolicy(policy, policy.owner_id, wallet.address).policyId,
    policy.id,
  );
  assert.equal(policy.rules[0].id, "provider-rule-0");
  assert.throws(() =>
    validateTransactionProofPolicy(
      { ...policy, rules: [{ ...policy.rules[0], allow_all: true }, policy.rules[1]] },
      policy.owner_id,
      wallet.address,
    ),
  );
  assert.throws(() =>
    validateTransactionProofPolicy(
      {
        ...policy,
        rules: [
          {
            ...policy.rules[0],
            conditions: [
              { ...policy.rules[0].conditions[0], unchecked: true },
              ...policy.rules[0].conditions.slice(1),
            ],
          },
          policy.rules[1],
        ],
      },
      policy.owner_id,
      wallet.address,
    ),
  );
  assert.throws(() =>
    validateTransactionProofPolicy(
      { ...policy, rules: [{ ...policy.rules[0], conditions: [null] }, policy.rules[1]] },
      policy.owner_id,
      wallet.address,
    ),
  );
});
