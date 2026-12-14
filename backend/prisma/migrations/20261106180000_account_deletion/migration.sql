-- Durable deletion intent blocks still-valid JWTs and preserves business history.
CREATE TABLE trevio.account_deletions (
  auth_user_id UUID PRIMARY KEY,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
ALTER TABLE trevio.account_deletions ENABLE ROW LEVEL SECURITY;
ALTER TABLE trevio.account_deletions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON trevio.account_deletions FROM PUBLIC;
DO $$
DECLARE target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=target_role) THEN
      EXECUTE format('REVOKE ALL ON trevio.account_deletions FROM %I', target_role);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='trevio_runtime') THEN
    REVOKE ALL ON trevio.account_deletions FROM trevio_runtime;
    GRANT SELECT, INSERT, UPDATE ON trevio.account_deletions TO trevio_runtime;
    GRANT DELETE ON trevio.user_profiles TO trevio_runtime;
    CREATE POLICY trevio_runtime_access ON trevio.account_deletions TO trevio_runtime USING (true) WITH CHECK (true);
  END IF;
END;
$$;

-- Lock the identity before writing a new active binding/profile. An in-flight
-- signup or invitation cannot restore access after deletion has committed.
CREATE FUNCTION trevio.guard_deleted_identity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.auth_user_id IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME <> 'user_profiles' THEN
    IF NEW.status::text = 'INACTIVE' THEN RETURN NEW; END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.auth_user_id::text, 61800));
  IF EXISTS (SELECT 1 FROM trevio.account_deletions WHERE auth_user_id = NEW.auth_user_id) THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Account deletion prevents reactivation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION trevio.guard_deleted_identity() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='trevio_runtime') THEN
    GRANT EXECUTE ON FUNCTION trevio.guard_deleted_identity() TO trevio_runtime;
  END IF;
END $$;
CREATE TRIGGER guard_deleted_identity BEFORE INSERT OR UPDATE ON trevio.memberships
  FOR EACH ROW EXECUTE FUNCTION trevio.guard_deleted_identity();
CREATE TRIGGER guard_deleted_identity BEFORE INSERT OR UPDATE ON trevio.employees
  FOR EACH ROW EXECUTE FUNCTION trevio.guard_deleted_identity();
CREATE TRIGGER guard_deleted_identity BEFORE INSERT OR UPDATE ON trevio.user_profiles
  FOR EACH ROW EXECUTE FUNCTION trevio.guard_deleted_identity();
