-- 0471 a firm's client and internal files (26 Dec 2026). Additive only.
--
-- One request row can now ask for one of four files. `pdf` is the plain PDF there is today, so every
-- row that exists keeps its meaning. One request at a time is now counted for each kind.
--
-- Rollback (forward-only migrator): a later migration removes the rows of the other kinds, puts the
-- old index back and drops the column.

ALTER TABLE project_estimate_exports
  ADD COLUMN kind text NOT NULL DEFAULT 'pdf',
  ADD CONSTRAINT project_estimate_exports_kind_ck
    CHECK (kind IN ('pdf', 'client_pdf', 'client_xlsx', 'internal_xlsx'));

DROP INDEX project_estimate_exports_active_uq;
CREATE UNIQUE INDEX project_estimate_exports_active_uq
  ON project_estimate_exports (project_id, version, kind)
  WHERE status IN ('queued', 'rendering');
