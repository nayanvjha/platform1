-- 0467 a room kept by a firm may belong to one of its jobs (27 Dec 2026).
-- Additive only.
--
-- * `job_id` is set when the room is first saved and never changes after that. The key names the firm
--   and the job together, so a room can never hang on the job of another firm.
-- * The row rules of 0464 already hold `intelligence_projects`, by its `firm_id`.
--
-- Rollback (forward-only migrator): a later migration DROPs the column and the key on projects.

ALTER TABLE projects ADD CONSTRAINT projects_firm_job_uq UNIQUE (firm_id, id);

ALTER TABLE intelligence_projects
  ADD COLUMN job_id uuid,
  ADD CONSTRAINT intelligence_projects_job_fk FOREIGN KEY (firm_id, job_id)
    REFERENCES projects (firm_id, id) ON DELETE CASCADE;
CREATE INDEX intelligence_projects_job_idx ON intelligence_projects (firm_id, job_id)
  WHERE job_id IS NOT NULL;
