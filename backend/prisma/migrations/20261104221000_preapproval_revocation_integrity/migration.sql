ALTER TABLE trevio.company_preapprovals
  DROP CONSTRAINT preapproval_revocation_fields,
  ADD CONSTRAINT preapproval_revocation_fields CHECK (
    (revoked_at IS NULL AND revoked_by IS NULL AND revocation_reason IS NULL) OR
    (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revocation_reason IS NOT NULL
      AND length(btrim(revoked_by)) > 0 AND length(btrim(revocation_reason)) > 0)
  );
