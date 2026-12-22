-- 0306 estimate PDF requests (INT-04 FR-10). One row per request; one active per version. Additive.
--
-- `document` holds the quote document as the API showed it at request time, only until the worker
-- has drawn it: it prints the professional's business details, so it is emptied on completion and
-- the rows and files are removed by account erasure. The file is private to the job's two people.
-- Rollback: a later migration drops the table; an older worker does not know the job and leaves it.

CREATE TABLE project_estimate_exports (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id           uuid        NOT NULL,
  version              integer     NOT NULL,
  requested_by_user_id uuid        REFERENCES users(id) ON DELETE SET NULL,
  status               text        NOT NULL DEFAULT 'queued',
  document             jsonb,
  page_count           integer,
  byte_size            integer,
  file_id              uuid        REFERENCES files(id) ON DELETE SET NULL,
  content_hash         text,
  error_code           text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_estimate_exports_estimate_fkey FOREIGN KEY (project_id, version)
    REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT project_estimate_exports_status_ck CHECK (status IN ('queued', 'rendering', 'ready', 'failed')),
  CONSTRAINT project_estimate_exports_error_ck CHECK ((status = 'failed') = (error_code IS NOT NULL)
    AND (error_code IS NULL OR error_code IN ('render', 'gone', 'stuck'))),
  CONSTRAINT project_estimate_exports_hash_ck CHECK (content_hash IS NULL OR content_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX project_estimate_exports_job_idx ON project_estimate_exports (project_id, version, created_at DESC);
CREATE UNIQUE INDEX project_estimate_exports_active_uq ON project_estimate_exports (project_id, version)
  WHERE status IN ('queued', 'rendering');

GRANT SELECT, INSERT, UPDATE ON project_estimate_exports TO tatva_app;
GRANT SELECT ON project_estimate_exports TO tatva_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON project_estimate_exports TO tatva_worker;
