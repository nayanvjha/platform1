-- 0416 a milestone of a job can name who looks after it (QA-05 section 6, TATVA-MVP-EXPERIENCE,
-- 27 Dec 2026). Additive only; older api and worker builds never read or write these columns.
--
-- Optional. Either one of the job's two people (`owner_side`) or somebody on the home project the job
-- hangs from (`owner_member_id`, a `project_members` row), never both. The API checks who may be
-- chosen on write, and on every read that the person is still there: a membership that has ended
-- (`left`, `removed`), one on another project and a deleted account all read as no owner. No user id
-- is kept here, so account deletion (J-10, which deletes the memberships) needs nothing new.
--
-- The owner is not part of what was agreed: it is in no estimate version and no approval hash, so a
-- confirmed milestone may lose its owner when a membership row is deleted (the 0116 guard compares
-- the agreed columns only). A closed job is frozen (0123) except for a person link cleared to null, so
-- the owner is named to that trigger as one: without this, a member of the home project could not
-- delete their account once the job had closed.
--
-- Rollback (forward-only migrator): nothing to switch off, older builds ignore the columns; a later
-- migration puts the 0123 trigger back without its argument and drops both columns.

ALTER TABLE project_milestones
  ADD COLUMN IF NOT EXISTS owner_side      text,
  ADD COLUMN IF NOT EXISTS owner_member_id uuid REFERENCES project_members(id) ON DELETE SET NULL;
ALTER TABLE project_milestones
  ADD CONSTRAINT project_milestones_owner_side_ck CHECK (owner_side IN ('homeowner', 'professional')),
  ADD CONSTRAINT project_milestones_owner_one_ck  CHECK (num_nonnulls(owner_side, owner_member_id) <= 1);
CREATE INDEX IF NOT EXISTS project_milestones_owner_idx
  ON project_milestones (owner_member_id) WHERE owner_member_id IS NOT NULL;

DROP TRIGGER project_closed_freeze ON project_milestones;
CREATE TRIGGER project_closed_freeze BEFORE INSERT OR UPDATE ON project_milestones
  FOR EACH ROW EXECUTE FUNCTION project_closed_freeze('owner_member_id');
