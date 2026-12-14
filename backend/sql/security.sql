-- Run explicitly as the migration/object owner, AFTER migrations, in the target DB.
-- Do not add trevio to Supabase Settings > Data API > Exposed schemas.
-- No password is stored here. Provision the LOGIN password separately.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'trevio_runtime') THEN
    CREATE ROLE trevio_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'trevio_runtime'
    AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolbypassrls))
    OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = 'trevio_runtime'::regrole)
    OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'trevio'::regnamespace AND relowner = 'trevio_runtime'::regrole)
  THEN RAISE EXCEPTION 'Runtime role must be unprivileged and must not own business tables';
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO trevio_runtime', current_database());
END;
$$;

REVOKE ALL ON SCHEMA trevio FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA trevio FROM PUBLIC, trevio_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA trevio FROM PUBLIC, trevio_runtime;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA trevio FROM PUBLIC, trevio_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA trevio REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA trevio REVOKE ALL ON SEQUENCES FROM PUBLIC;

DO $$
DECLARE target_role text;
BEGIN
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA trevio FROM %I', target_role);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA trevio FROM %I', target_role);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA trevio FROM %I', target_role);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA trevio FROM %I', target_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA trevio REVOKE ALL ON TABLES FROM %I', target_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA trevio REVOKE ALL ON SEQUENCES FROM %I', target_role);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA trevio REVOKE ALL ON FUNCTIONS FROM %I', target_role);
    END IF;
  END LOOP;
END;
$$;

GRANT USAGE ON SCHEMA trevio TO trevio_runtime;
GRANT SELECT, INSERT, UPDATE ON
  trevio.companies, trevio.memberships, trevio.employees, trevio.invitations,
  trevio.treasuries, trevio.treasury_signers, trevio.treasury_balance_observations,
  trevio.categories, trevio.category_budgets, trevio.spending_policies,
  trevio.policy_categories, trevio.spending_accounts, trevio.employee_period_transitions,
  trevio.expenses, trevio.expense_reservations, trevio.blockchain_transactions,
  trevio.topup_quotes, trevio.topup_orders, trevio.payment_jobs,
  trevio.sandbox_events, trevio.idempotency_records, trevio.outbox_messages,
  trevio.user_profiles, trevio.company_registrations, trevio.account_deletions
TO trevio_runtime;
-- Replace policy category sets by delete/insert; financial history has no DELETE.
GRANT DELETE ON trevio.policy_categories TO trevio_runtime;
GRANT DELETE ON trevio.user_profiles TO trevio_runtime;
GRANT SELECT, INSERT ON trevio.audit_events, trevio.expense_evaluations,
  trevio.spending_account_assignments TO trevio_runtime;
GRANT EXECUTE ON FUNCTION trevio.reject_history_mutation(), trevio.guard_expense_payment(),
  trevio.guard_reservation_amount(), trevio.guard_deleted_identity() TO trevio_runtime;

-- New tables default to read/insert only for runtime. Reapply this script after DDL
-- to install RLS and explicit UPDATE grants. Never grant on ALL tables to runtime:
-- that would expose Prisma's migration ledger too.
ALTER DEFAULT PRIVILEGES IN SCHEMA trevio GRANT SELECT, INSERT ON TABLES TO trevio_runtime;

DO $$
DECLARE business_table record;
BEGIN
  FOR business_table IN SELECT tablename FROM pg_tables
    WHERE schemaname = 'trevio' AND tablename NOT IN ('_prisma_migrations', 'company_preapprovals')
  LOOP
    EXECUTE format('ALTER TABLE trevio.%I ENABLE ROW LEVEL SECURITY', business_table.tablename);
    EXECUTE format('ALTER TABLE trevio.%I FORCE ROW LEVEL SECURITY', business_table.tablename);
    EXECUTE format('DROP POLICY IF EXISTS trevio_runtime_access ON trevio.%I', business_table.tablename);
    EXECUTE format('CREATE POLICY trevio_runtime_access ON trevio.%I TO trevio_runtime USING (true) WITH CHECK (true)', business_table.tablename);
  END LOOP;
END;
$$;

-- Operator decisions are not ordinary runtime business writes. Keep the same
-- consume-only contract installed by the admission migrations after every deploy.
REVOKE ALL PRIVILEGES (id, email, operator, reason, created_at, consumed_at,
  company_id, revoked_at, revoked_by, revocation_reason)
  ON trevio.company_preapprovals FROM trevio_runtime;
GRANT SELECT ON trevio.company_preapprovals TO trevio_runtime;
GRANT UPDATE (consumed_at, company_id) ON trevio.company_preapprovals TO trevio_runtime;
ALTER TABLE trevio.company_preapprovals ENABLE ROW LEVEL SECURITY;
ALTER TABLE trevio.company_preapprovals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS trevio_runtime_access ON trevio.company_preapprovals;
DROP POLICY IF EXISTS preapproval_runtime_read ON trevio.company_preapprovals;
DROP POLICY IF EXISTS preapproval_runtime_consume ON trevio.company_preapprovals;
CREATE POLICY preapproval_runtime_read ON trevio.company_preapprovals
  FOR SELECT TO trevio_runtime USING (true);
CREATE POLICY preapproval_runtime_consume ON trevio.company_preapprovals
  FOR UPDATE TO trevio_runtime
  USING (consumed_at IS NULL AND revoked_at IS NULL)
  WITH CHECK (consumed_at IS NOT NULL AND company_id IS NOT NULL AND revoked_at IS NULL);

-- No Data API policy. Tenant authorization is enforced by the API and scoped FKs.
-- Future functions may retain PostgreSQL's global PUBLIC EXECUTE default; schema
-- USAGE is still denied. Reapply explicit function revokes after every migration.
COMMIT;
