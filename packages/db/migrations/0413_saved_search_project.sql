-- 0413 a saved directory search can belong to a home project (HZ-06 FR-7, TATVA-MVP-EXPERIENCE,
-- 27 Dec 2026). Additive only; older api and worker builds never read the column.
--
-- Optional, and only one of the member's own projects (checked by the API on save, and again on every
-- read by the owner in the join). Deleting the project leaves the search, without a project.
--
-- Rollback (forward-only migrator): nothing to switch off, older builds ignore the column; a later
-- migration drops it.

ALTER TABLE saved_directory_searches
  ADD COLUMN IF NOT EXISTS home_project_id uuid REFERENCES home_projects(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS saved_directory_searches_project_idx
  ON saved_directory_searches (home_project_id) WHERE home_project_id IS NOT NULL;
