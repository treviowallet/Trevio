-- Platform-only, one-use approvals. Existing companies and access states are unchanged.
CREATE TABLE trevio.company_preapprovals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(320) NOT NULL CHECK (email = lower(btrim(email))),
  operator VARCHAR(100) NOT NULL CHECK (length(btrim(operator)) > 0),
  reason VARCHAR(500) NOT NULL CHECK (length(btrim(reason)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consumed_at TIMESTAMPTZ,
  company_id UUID UNIQUE REFERENCES trevio.companies(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  revoked_at TIMESTAMPTZ,
  revoked_by VARCHAR(100),
  revocation_reason VARCHAR(500),
  CONSTRAINT preapproval_consumption_pair CHECK ((consumed_at IS NULL) = (company_id IS NULL)),
  CONSTRAINT preapproval_revocation_fields CHECK (
    (revoked_at IS NULL AND revoked_by IS NULL AND revocation_reason IS NULL) OR
    (revoked_at IS NOT NULL AND length(btrim(revoked_by)) > 0 AND length(btrim(revocation_reason)) > 0)
  ),
  CONSTRAINT preapproval_terminal_state CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX company_preapprovals_email_idx ON trevio.company_preapprovals(email);
CREATE UNIQUE INDEX company_preapprovals_active_email_unique ON trevio.company_preapprovals(email)
  WHERE consumed_at IS NULL AND revoked_at IS NULL;

CREATE FUNCTION trevio.guard_company_preapproval() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, trevio AS $$
BEGIN
  IF OLD.consumed_at IS NOT NULL OR OLD.revoked_at IS NOT NULL OR
     (NEW.id, NEW.email, NEW.operator, NEW.reason, NEW.created_at) IS DISTINCT FROM
     (OLD.id, OLD.email, OLD.operator, OLD.reason, OLD.created_at)
  THEN RAISE EXCEPTION 'Preapproval history is immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER company_preapprovals_history_guard BEFORE UPDATE ON trevio.company_preapprovals
  FOR EACH ROW EXECUTE FUNCTION trevio.guard_company_preapproval();
CREATE TRIGGER company_preapprovals_no_delete BEFORE DELETE ON trevio.company_preapprovals
  FOR EACH ROW EXECUTE FUNCTION trevio.reject_history_mutation();

ALTER TABLE trevio.company_preapprovals ENABLE ROW LEVEL SECURITY;
ALTER TABLE trevio.company_preapprovals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON trevio.company_preapprovals FROM PUBLIC;
DO $$
DECLARE role_name TEXT;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON trevio.company_preapprovals FROM %I', role_name);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'trevio_runtime') THEN
    -- Runtime can consume an existing approval, but cannot grant, revoke or recycle it.
    REVOKE ALL ON trevio.company_preapprovals FROM trevio_runtime;
    GRANT SELECT ON trevio.company_preapprovals TO trevio_runtime;
    GRANT UPDATE (consumed_at, company_id) ON trevio.company_preapprovals TO trevio_runtime;
    CREATE POLICY preapproval_runtime_read ON trevio.company_preapprovals
      FOR SELECT TO trevio_runtime USING (true);
    CREATE POLICY preapproval_runtime_consume ON trevio.company_preapprovals
      FOR UPDATE TO trevio_runtime
      USING (consumed_at IS NULL AND revoked_at IS NULL)
      WITH CHECK (consumed_at IS NOT NULL AND company_id IS NOT NULL AND revoked_at IS NULL);
  END IF;
END;
$$;
