# Runbook: a background queue is failing or backing up

Written for G-26 (26 Nov 2026). Applies to the worker queues media, maintenance, ai, exports, canvas-export and notifications.

## How you find out
- Sentry: an error tagged `queue`, `job` and `error_class` ("job failed for good"). Every final failure goes there (`apps/worker/src/failures.ts`).
- Console: **Tatva AI and media > Queues** shows waiting, running, delayed and failed counts, the oldest wait, and the latest failed jobs (ids only).
- Database: `SELECT queue, job_name, error_class, count(*) FROM job_failures WHERE status = 'open' GROUP BY 1, 2, 3;`

## What to do
1. Look at the error class on the Queues page or in Sentry. `ECONNRESET`, `TimeoutError` or a provider error usually means an outside service blipped. A `TypeError` or `ZodError` usually means a code fault: do not retry it until it is fixed.
2. Check the worker is alive: in Railway, open the worker's logs. If `WORKER_HEALTH_PORT` is set, `GET /healthz` on that port inside the private network answers `ready` or `degraded` (Valkey and the database).
3. If the cause is gone, retry from the console: with `features.admin_job_failures` on, Ops open the failed job and choose Retry (a reason is required and audited `job_failure.retry`). Discard a job whose object no longer exists (audited `job_failure.discard`).
4. If one queue is stuck behind a long job (the oldest wait keeps rising while running stays at 1), restart the worker service in Railway. Jobs that were running come back as stalled and are run again.
5. Write down what happened in the incident notes, with the job ids from the console (never member text).

## Geometry jobs (AHS-P11.3, 13 Dec 2026)
- `geom-eval` (3D previews) runs on the `ai` queue; `geom-export` (piece export files) on `exports`; `geom-reaper` and `geom-cache-sweep` on `maintenance`.
- A failed preview ends inside its job, so it is **not** on the failed-jobs list and has nothing to retry. It shows in Sentry (`job=geom-eval`) and in the "Geometry previews and Tatva AI parts" block of the Queues page. Follow [geometry-executor.md](geometry-executor.md).
- A `geom-export`, `geom-reaper` or `geom-cache-sweep` job that throws past its last try is on the failed-jobs list like any other: retry it once the cause is gone. A reaper or sweep failure is safe to leave until the next scheduled run.
- Too many previews waiting: pause `geom_eval` in **Tatva AI settings** so other Tatva AI jobs on the `ai` queue keep moving; commands in [geometry-executor.md](geometry-executor.md).
