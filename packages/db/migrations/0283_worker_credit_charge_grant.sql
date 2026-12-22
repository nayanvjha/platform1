-- 0283 the worker can charge a finished Tatva AI run its credits (G-24, found on staging 20 Dec 2026).
--
-- J-30 ends a run and, in the same transaction, calls `chargeRun` (apps/worker/src/ai/credits.ts).
-- 0082 gave the charge rights to `tatva_ai` only, and gave `tatva_worker` SELECT and DELETE (for J-10
-- account deletion). Where the AI jobs run on the worker's own login (no DATABASE_URL_AI), every
-- priced run stored its images, then failed on "permission denied for table credit_accounts" and
-- ended `failed` with nothing charged, though the provider had been paid.
--
-- Exactly what the charge runs, as column grants:
-- * credit_accounts: INSERT (user_id) for the account row if missing; UPDATE (balance) for the new
--   balance, which also allows the SELECT ... FOR UPDATE lock (SELECT is already granted).
-- * credit_ledger: INSERT of the charge row's columns (`id` and `created_at` take their defaults;
--   RETURNING id uses the SELECT already granted). The ledger stays append-only by its trigger.
-- ai_runs (UPDATE) and analytics_events (INSERT) were already granted to tatva_worker (0020, 0001).
-- Additive; no data change; no sequence (both keys are uuid or the member id).
-- Rollback: REVOKE INSERT (user_id), UPDATE (balance) ON credit_accounts FROM tatva_worker;
--           REVOKE INSERT (user_id, kind, amount, balance_after, capability, ai_run_id, idempotency_key)
--             ON credit_ledger FROM tatva_worker.

GRANT INSERT (user_id), UPDATE (balance) ON credit_accounts TO tatva_worker;
GRANT INSERT (user_id, kind, amount, balance_after, capability, ai_run_id, idempotency_key)
  ON credit_ledger TO tatva_worker;
