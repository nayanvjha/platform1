-- 0251 Tatva AI moodboard assist runs (MB-08, 19 Dec 2026). Forward-only, additive.
-- One row ties a moodboard (canvas document) to the Tatva AI run that suggested directions for it, with the
-- brief the person edited and the saves they picked, so reopening the sheet shows the last result without a
-- new run. Owner-only: every read and write filters on `member_id`. Nothing here holds a picture or a price.
-- Rollback: DROP TABLE canvas_assist_runs (nothing else references it).
CREATE TABLE canvas_assist_runs (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id       uuid        NOT NULL REFERENCES canvas_documents(id) ON DELETE CASCADE,
  member_id         uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ai_run_id         uuid        REFERENCES ai_runs(id) ON DELETE SET NULL,
  brief             jsonb       NOT NULL,
  save_item_ids     uuid[]      NOT NULL DEFAULT '{}',
  applied_direction integer,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT canvas_assist_runs_brief_ck CHECK (jsonb_typeof(brief) = 'object'),
  CONSTRAINT canvas_assist_runs_saves_ck CHECK (cardinality(save_item_ids) <= 12),
  CONSTRAINT canvas_assist_runs_applied_ck CHECK (applied_direction IS NULL OR applied_direction BETWEEN 0 AND 2)
);
CREATE INDEX canvas_assist_runs_doc_idx ON canvas_assist_runs (document_id, member_id, created_at DESC);
-- The API reads, writes and marks the applied direction; staff read; the worker erases a member's rows.
GRANT SELECT, INSERT, UPDATE ON canvas_assist_runs TO tatva_app;
GRANT SELECT ON canvas_assist_runs TO tatva_admin;
GRANT SELECT, DELETE ON canvas_assist_runs TO tatva_worker;
