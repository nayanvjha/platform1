-- 0360 cut out a picture on a moodboard (MB-03, 23 Dec 2026). Forward-only, additive.
-- One row per ask: which picture, who asked, how it ended. Owner-only: every read and write in the API
-- filters on `member_id`. It holds no words a person wrote and no picture, only the ids. The picture made
-- is a private `canvas_asset` file of the same person (`files.source_file_id` names the original).
-- `placed_element_id` is set once, when the finished picture is put on the moodboard.
-- Rollback: DROP TABLE canvas_cutout_jobs (nothing else references it).
CREATE TABLE canvas_cutout_jobs (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id       uuid        NOT NULL REFERENCES canvas_documents(id) ON DELETE CASCADE,
  element_id        uuid        NOT NULL,
  member_id         uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_file_id    uuid        NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  status            text        NOT NULL DEFAULT 'queued',
  error             text,
  file_id           uuid        REFERENCES files(id) ON DELETE SET NULL,
  placed_element_id uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  finished_at       timestamptz,
  CONSTRAINT canvas_cutout_jobs_status_ck CHECK (status IN ('queued', 'running', 'done', 'failed', 'cancelled')),
  CONSTRAINT canvas_cutout_jobs_error_ck  CHECK (error IS NULL OR char_length(error) <= 64)
);
-- One at a time for each picture and person.
CREATE UNIQUE INDEX canvas_cutout_jobs_active_uq ON canvas_cutout_jobs (element_id, member_id)
  WHERE status IN ('queued', 'running');
CREATE INDEX canvas_cutout_jobs_element_idx ON canvas_cutout_jobs (element_id, member_id, created_at DESC);
CREATE INDEX canvas_cutout_jobs_document_idx ON canvas_cutout_jobs (document_id);
CREATE INDEX canvas_cutout_jobs_member_idx ON canvas_cutout_jobs (member_id);
CREATE INDEX canvas_cutout_jobs_source_idx ON canvas_cutout_jobs (source_file_id);
CREATE INDEX canvas_cutout_jobs_file_idx ON canvas_cutout_jobs (file_id);
GRANT SELECT, INSERT, UPDATE ON canvas_cutout_jobs TO tatva_app;
GRANT SELECT ON canvas_cutout_jobs TO tatva_admin;
GRANT SELECT, UPDATE, DELETE ON canvas_cutout_jobs TO tatva_worker;
