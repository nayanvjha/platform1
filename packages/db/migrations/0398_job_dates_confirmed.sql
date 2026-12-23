-- 0398 the homeowner's own word on the milestone dates (INT-06, 23 Dec 2026). Additive only; older
-- api and worker builds never read this column.
--
-- * projects.start_dates_confirmed_at: when the homeowner said the agreed milestone dates suit them,
--   on the "Your job has started" checklist. It changes no date and no milestone.
--
-- Rollback (forward-only migrator): switch `mvx_job_start` off; a later migration drops the column.

ALTER TABLE projects ADD COLUMN start_dates_confirmed_at timestamptz;
