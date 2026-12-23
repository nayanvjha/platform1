-- 0403 member last opened (INT-08 FR-3, TATVA-MVP-EXPERIENCE).
-- Additive only: one new table, no existing row changes. One row per member: the Project, or the Job
-- on it, that the member opened last, so Home continues there on any device. Written only by its
-- owner. A deleted Project takes the row with it; a deleted Job leaves its Project.
--
-- Erasing an account keeps the users row as a tombstone, so the worker deletes this row itself.
--
-- Rollback strategy (forward-only migrator): a later migration DROP TABLE member_last_opened.

CREATE TABLE member_last_opened (
  user_id         uuid        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  home_project_id uuid        NOT NULL REFERENCES home_projects(id) ON DELETE CASCADE,
  job_id          uuid        REFERENCES projects(id) ON DELETE SET NULL,
  opened_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX member_last_opened_project_idx ON member_last_opened (home_project_id);
CREATE INDEX member_last_opened_job_idx ON member_last_opened (job_id) WHERE job_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON member_last_opened TO tatva_app;
GRANT SELECT, DELETE ON member_last_opened TO tatva_worker;
