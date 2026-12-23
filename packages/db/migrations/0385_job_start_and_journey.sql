-- 0385 job start and project journey (INT-05, INT-06, INT-07, 23 Dec 2026). Additive only; older api
-- and worker builds never read these columns or this table.
--
-- * projects.start_checklist_dismissed_at: when the homeowner put the "Your job has started"
--   checklist away. It comes back after 7 days while an item is still open.
-- * project_estimates.decline_reason: the homeowner's own words when they decline (optional). The
--   account-deletion job clears it with the homeowner's account.
-- * home_projects.budget_decisions: the owner's answers where a quote and their budget band disagree.
--   Its own column, not a key in `design`: a design save rebuilds that object. It goes with the project.
-- * home_project_stage_skips: a journey stage marked "Not needed", for the whole project.
-- * project_events_weekly_uq: at most one weekly update line per job per ISO week.
--
-- Rollback (forward-only migrator): switch `mvx_job_start` and `mvx_brain_panel` off; a later
-- migration drops the index, the table and the columns.

ALTER TABLE projects ADD COLUMN start_checklist_dismissed_at timestamptz;

ALTER TABLE project_estimates ADD COLUMN decline_reason text;
ALTER TABLE project_estimates ADD CONSTRAINT project_estimates_decline_reason_ck CHECK (
  decline_reason IS NULL OR char_length(decline_reason) BETWEEN 1 AND 300);

ALTER TABLE home_projects ADD COLUMN budget_decisions jsonb;
ALTER TABLE home_projects ADD CONSTRAINT home_projects_budget_decisions_ck CHECK (
  budget_decisions IS NULL
  OR (jsonb_typeof(budget_decisions) = 'array' AND jsonb_array_length(budget_decisions) <= 20));

CREATE TABLE home_project_stage_skips (
  home_project_id uuid        NOT NULL REFERENCES home_projects(id) ON DELETE CASCADE,
  stage_key       text        NOT NULL,
  user_id         uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT home_project_stage_skips_key_ck CHECK (stage_key IN
    ('ideas', 'brief', 'concept', 'plan', 'professional', 'quote', 'job')),
  PRIMARY KEY (home_project_id, stage_key)
);
CREATE INDEX home_project_stage_skips_user_idx ON home_project_stage_skips (user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON home_project_stage_skips TO tatva_app;
GRANT SELECT ON home_project_stage_skips TO tatva_admin;
GRANT SELECT, DELETE ON home_project_stage_skips TO tatva_worker;

CREATE UNIQUE INDEX project_events_weekly_uq ON project_events (project_id, (payload->>'week'))
  WHERE payload->>'change' = 'weekly_update';
