-- AHS-P11.3: AHS health, read only. The same numbers as the console's Queues page
-- (`GET /admin/ops/geometry`), for staff who have database read access and no console
-- (production has no console yet). Counts, codes and numbers only: no spec, plan, member or job id.
-- Run in a read-only session, for example:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c 'SET default_transaction_read_only = on' -f docs/runbooks/sql/ahs-health.sql
-- Months are counted in India time, as the Tatva AI envelope is.

-- 1. Geometry jobs by status, last hour and last day (by created_at), with timeouts,
--    failure rate, p95 wall time and p95 queue wait.
SELECT w.win AS window,
       count(g.id) FILTER (WHERE g.status = 'queued')::int    AS queued,
       count(g.id) FILTER (WHERE g.status = 'running')::int   AS running,
       count(g.id) FILTER (WHERE g.status = 'done')::int      AS done,
       count(g.id) FILTER (WHERE g.status = 'failed')::int    AS failed,
       count(g.id) FILTER (WHERE g.status = 'cancelled')::int AS cancelled,
       count(g.id) FILTER (WHERE g.error_code = 'TIMED_OUT')::int AS timed_out,
       round(count(g.id) FILTER (WHERE g.status = 'failed')::numeric
             / nullif(count(g.id) FILTER (WHERE g.status IN ('done', 'failed')), 0), 4) AS failure_rate,
       percentile_disc(0.95) WITHIN GROUP (ORDER BY g.wall_ms)
         FILTER (WHERE g.wall_ms IS NOT NULL) AS p95_wall_ms,
       percentile_disc(0.95) WITHIN GROUP (
         ORDER BY greatest(0, round(extract(epoch FROM g.started_at - g.created_at) * 1000))::int)
         FILTER (WHERE g.started_at IS NOT NULL) AS p95_queue_wait_ms
  FROM (VALUES ('1h', interval '1 hour'), ('24h', interval '24 hours')) AS w(win, span)
  LEFT JOIN geometry_jobs g ON g.created_at > now() - w.span
 GROUP BY w.win, w.span
 ORDER BY w.span;

-- 2. Error codes over the last day.
SELECT error_code, count(*)::int AS n
  FROM geometry_jobs
 WHERE created_at > now() - interval '24 hours' AND error_code IS NOT NULL
 GROUP BY error_code
 ORDER BY n DESC, error_code;

-- 3. Executor id and version over the last day (a new version after a bump shows here).
SELECT executor_id, executor_version, count(*)::int AS runs
  FROM geometry_jobs
 WHERE created_at > now() - interval '24 hours'
 GROUP BY executor_id, executor_version
 ORDER BY runs DESC, executor_id, executor_version;

-- 4. Tatva AI furniture part proposals this month: runs, failed runs, repair events.
SELECT count(*)::int AS runs,
       count(*) FILTER (WHERE r.status IN ('failed', 'blocked_policy', 'unclear_photo'))::int AS failed,
       (SELECT count(*)::int
          FROM ai_run_events e JOIN ai_runs x ON x.id = e.run_id
         WHERE e.step = 'repair' AND x.capability = 'part_model'
           AND x.created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
       ) AS repair_events
  FROM ai_runs r
 WHERE r.capability = 'part_model'
   AND r.created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';

-- 5. Tatva AI envelope this month: the limit, spent and reserved. Share used = (spent + reserved) / limit.
SELECT (SELECT CASE WHEN jsonb_typeof(value) = 'number' THEN (value)::text::bigint END
          FROM settings WHERE key = 'ai.envelope_paise_month') AS envelope_paise,
       coalesce(sum(cost_paise), 0)::bigint AS spent_paise,
       (SELECT coalesce(sum(reserved_paise), 0)::bigint FROM ai_runs
         WHERE status IN ('queued', 'running', 'partial')) AS reserved_paise
  FROM ai_runs
 WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';

-- 6. Model failures by provider and model this month (R/20 class "model"; Claude and Gemini).
SELECT capability::text AS capability, provider, model_id, error_code, count(*)::int AS n
  FROM ai_runs
 WHERE status = 'failed'
   AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'
 GROUP BY 1, 2, 3, 4
 ORDER BY n DESC
 LIMIT 50;
