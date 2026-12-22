-- 0290 moderation appeals, server half (PT-10 part 3, 22 Dec 2026).
-- Nothing here is read or written by a request while `features.mvx_moderation_appeals` is off.
--
-- * `removal_requests.restore_snapshot`: what a removal was about to change (each file's moderation
--   state, each project's status, hold and cover), ids and states only. An overturned appeal puts
--   exactly that back. NULL on a removal made before the switch was on: it cannot be overturned.
-- * `removal_requests.restored_at`: when the worker finished putting overturned content back. The
--   15-minute sweep finds overturned removals without it, so a lost job is never a lost restore.
-- * `removed_fingerprints.report_id`: a staff hide on a report keeps fingerprints too (FR-8), so a
--   row belongs to a removal request or to a report, never both. This relaxes NOT NULL on
--   `removal_request_id`; every existing row stays valid.
-- * tatva_admin may delete fingerprints: an overturned decision releases its own.
--
-- Rollback (forward-only migrator): columns are nullable and unused while the switch is off. NOT
-- NULL can return only after the rows with a `report_id` are deleted.

ALTER TABLE removal_requests
  ADD COLUMN restore_snapshot jsonb,
  ADD COLUMN restored_at      timestamptz,
  ADD CONSTRAINT removal_restored_ck CHECK (restored_at IS NULL OR appeal_state IS NOT DISTINCT FROM 'overturned');

ALTER TABLE removed_fingerprints
  ADD COLUMN report_id uuid REFERENCES reports(id) ON DELETE RESTRICT,
  ALTER COLUMN removal_request_id DROP NOT NULL,
  ADD CONSTRAINT removed_fp_one_source_ck CHECK ((removal_request_id IS NULL) <> (report_id IS NULL));
CREATE UNIQUE INDEX removed_fingerprints_report_uq ON removed_fingerprints (report_id, sha256)
  WHERE report_id IS NOT NULL;

GRANT DELETE ON removed_fingerprints TO tatva_admin;
GRANT UPDATE (restored_at) ON removal_requests TO tatva_worker;
