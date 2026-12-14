-- Preserve the applied initial migration and every existing payment row.
-- Legacy deposits without a verified instruction index must be reconciled first;
-- never assume instruction 0 or infer deposits from an aggregate balance delta.
BEGIN;

ALTER TABLE trevio.blockchain_transactions
  ADD CONSTRAINT blockchain_deposit_instruction_finality_check CHECK (
    kind <> 'TREASURY_DEPOSIT' OR (
      instruction_index IS NOT NULL AND instruction_index >= 0 AND status = 'FINALIZED'
    )
  );

DROP INDEX trevio.blockchain_transactions_network_signature_key;

-- All payment kinds, owners and states share this identity, even after expiry.
CREATE UNIQUE INDEX blockchain_payment_signature_key
  ON trevio.blockchain_transactions(network, signature)
  WHERE kind IN ('EXPENSE_PAYMENT', 'SANDBOX_TOPUP');

-- PostgreSQL NULLs are distinct: nullable payment instruction indices do not
-- constrain payments here. The CHECK makes every deposit index non-null.
CREATE UNIQUE INDEX blockchain_deposit_identity_key
  ON trevio.blockchain_transactions(network, signature, instruction_index, treasury_id);

CREATE INDEX blockchain_transactions_network_signature_idx
  ON trevio.blockchain_transactions(network, signature);

COMMIT;
