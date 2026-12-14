-- Run as the ledger owner. Keep Prisma history in its current schema.
-- No application data or migration rows are deleted or moved.
BEGIN;

DO $$
DECLARE target_role text;
BEGIN
  IF to_regclass('public._prisma_migrations') IS NULL THEN
    RAISE EXCEPTION 'Expected public Prisma migration ledger not found; nothing changed';
  END IF;
  ALTER TABLE public._prisma_migrations ENABLE ROW LEVEL SECURITY;
  REVOKE ALL PRIVILEGES ON TABLE public._prisma_migrations FROM PUBLIC;
  FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role', 'trevio_runtime'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
      EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public._prisma_migrations FROM %I', target_role);
    END IF;
  END LOOP;
END;
$$;

COMMIT;
