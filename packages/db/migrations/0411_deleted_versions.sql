-- 0411 deleting one version of a room design (AI-12 FR-10, TATVA-MVP-EXPERIENCE, 27 Dec 2026).
-- The owner may delete one picture of a design without deleting the design.
--
-- * `redesign_versions.deleted_at`: the row stays, because numbering, earlier edits, runs and stopped
--   shares still point at it. Every reader leaves it out, and its links answer as stopped.
-- * Its file is no longer owned by the version, so the daily retention sweep marks it once the grace
--   for unkept pictures has passed, counted from the deletion, and the file purge removes it. The purge
--   then empties `file_id`, which only a deleted version may have.
-- * `ai_file_is_owned_by_project()` counts live versions only (0080's body, two lines changed). The
--   person's own photo a version was made from stays owned as before.
--
-- Rollback (forward-only migrator): a later migration restores the 0080 body of the function and leaves
-- the column. Older api and worker builds do not read `deleted_at`: they would list a deleted version
-- again until its file is gone, and never a version without a file, because they join the file.

ALTER TABLE redesign_versions
  ADD COLUMN deleted_at timestamptz,
  ALTER COLUMN file_id DROP NOT NULL,
  ADD CONSTRAINT redesign_versions_file_ck CHECK (file_id IS NOT NULL OR deleted_at IS NOT NULL);
CREATE INDEX redesign_versions_deleted_idx ON redesign_versions (deleted_at)
  WHERE deleted_at IS NOT NULL AND file_id IS NOT NULL;

-- The file purge (worker) empties the file of a deleted version.
GRANT UPDATE (file_id) ON redesign_versions TO tatva_worker;

CREATE OR REPLACE FUNCTION ai_file_is_owned_by_project(fid uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM room_photo_set_files WHERE file_id = fid)
      OR EXISTS (SELECT 1 FROM room_redesigns WHERE source_file_id = fid OR saved_file_id = fid)
      OR EXISTS (SELECT 1 FROM redesign_versions
                  WHERE (file_id = fid AND deleted_at IS NULL) OR original_file_id = fid)
      OR EXISTS (SELECT 1 FROM design_projects WHERE source_file_id = fid)
      OR EXISTS (SELECT 1 FROM workspace_references WHERE file_id = fid)
      OR EXISTS (SELECT 1 FROM workspace_edits WHERE mask_file_id = fid)
      OR EXISTS (SELECT 1 FROM ai_run_outputs o
                  WHERE o.master_file_id = fid AND o.file_id IS NOT NULL
                    AND (EXISTS (SELECT 1 FROM redesign_versions v
                                  WHERE v.file_id = o.file_id AND v.deleted_at IS NULL)
                      OR EXISTS (SELECT 1 FROM room_redesigns r WHERE r.saved_file_id = o.file_id)))
      OR EXISTS (SELECT 1 FROM collections WHERE cover_file_id = fid)
      OR EXISTS (SELECT 1 FROM project_assets WHERE file_id = fid AND deleted_at IS NULL)
      OR EXISTS (SELECT 1 FROM ai_runs WHERE mask_file_id = fid AND deleted_at IS NULL)
      OR EXISTS (SELECT 1 FROM canvas_elements WHERE file_id = fid AND deleted_at IS NULL)
      OR EXISTS (SELECT 1 FROM canvas_versions WHERE file_ids @> ARRAY[fid])
$$;
