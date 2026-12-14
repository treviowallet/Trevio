-- Operator-reviewed template, not a Prisma migration. Never execute on an
-- unidentified database. Enable pg_cron/pg_net and put WORKER_SECRET in Vault
-- under trevio_worker_secret through the Supabase Dashboard before installation.
-- Replace the one fixed URL below; keep this job inactive until operational gates.
DO $setup$
DECLARE
  worker_url CONSTANT text := 'https://REPLACE_API_HOST/internal/workers/payments/run';
  job_id bigint;
  worker_command text;
BEGIN
  IF worker_url LIKE '%REPLACE_%'
     OR worker_url !~ '^https://[a-zA-Z0-9.-]+/internal/workers/payments/run$' THEN
    RAISE EXCEPTION 'Configure the fixed HTTPS worker URL before installing Cron';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE EXCEPTION 'Enable pg_cron and pg_net before installing Cron';
  END IF;
  IF (SELECT count(*) FROM vault.decrypted_secrets
      WHERE name = 'trevio_worker_secret' AND length(decrypted_secret) >= 32) <> 1 THEN
    RAISE EXCEPTION 'Configure one valid worker secret in Vault before installing Cron';
  END IF;
  worker_command := format($command$
    SELECT net.http_post(
      url := %L,
      body := '{}'::jsonb,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          SELECT decrypted_secret FROM vault.decrypted_secrets
          WHERE name = 'trevio_worker_secret'
        )
      ),
      timeout_milliseconds := 40000
    );
  $command$, worker_url);
  job_id := cron.schedule('trevio-payments', '15 seconds', worker_command);
  PERFORM cron.alter_job(job_id, active := false);
END;
$setup$;

-- Review only metadata; do not select Vault plaintext or pg_net request headers.
SELECT jobid, jobname, schedule, active FROM cron.job WHERE jobname = 'trevio-payments';

-- After the HTTP/Auth/worker/connectivity gates pass, enable explicitly:
-- SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname='trevio-payments'), active := true);
-- Stop scheduling without deleting financial state:
-- SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname='trevio-payments'), active := false);

-- Monitoring (response content can contain business IDs; keep operator-only).
-- SELECT id, status_code, timed_out, error_msg, created
-- FROM net._http_response ORDER BY created DESC LIMIT 20;
-- SELECT jobid, runid, status, start_time, end_time
-- FROM cron.job_run_details ORDER BY start_time DESC LIMIT 20;
