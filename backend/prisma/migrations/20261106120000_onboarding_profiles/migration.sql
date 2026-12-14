-- Additive registration data; no identity, approval, financial balance or wallet changes.
CREATE TABLE trevio.user_profiles (
  auth_user_id UUID PRIMARY KEY,
  full_name VARCHAR(120) NOT NULL CHECK (length(btrim(full_name)) > 0),
  job_title VARCHAR(120), phone VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE trevio.company_registrations (
  company_id UUID PRIMARY KEY REFERENCES trevio.companies(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  country_code VARCHAR(2) NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  tax_id VARCHAR(40) NOT NULL CHECK (length(btrim(tax_id)) > 0),
  business_email VARCHAR(320) NOT NULL,
  business_phone VARCHAR(32) NOT NULL,
  address_line_1 VARCHAR(200) NOT NULL,
  address_line_2 VARCHAR(200), city VARCHAR(120) NOT NULL,
  region VARCHAR(120) NOT NULL, postal_code VARCHAR(24) NOT NULL,
  website VARCHAR(300), industry VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE trevio.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE trevio.user_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE trevio.company_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE trevio.company_registrations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON trevio.user_profiles, trevio.company_registrations FROM PUBLIC;
DO $$
DECLARE target_role TEXT;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=target_role) THEN
      EXECUTE format('REVOKE ALL ON trevio.user_profiles, trevio.company_registrations FROM %I', target_role);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='trevio_runtime') THEN
    REVOKE ALL ON trevio.user_profiles, trevio.company_registrations FROM trevio_runtime;
    GRANT SELECT, INSERT, UPDATE ON trevio.user_profiles, trevio.company_registrations TO trevio_runtime;
    CREATE POLICY trevio_runtime_access ON trevio.user_profiles TO trevio_runtime USING (true) WITH CHECK (true);
    CREATE POLICY trevio_runtime_access ON trevio.company_registrations TO trevio_runtime USING (true) WITH CHECK (true);
  END IF;
END;
$$;
