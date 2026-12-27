-- 0463 Tatva Intelligence projects of a firm, and the firm's rate book (26 Dec 2026).
--
-- * `intelligence_projects` is one bedroom: the talk, the facts, the designs on offer. It belongs to
--   the firm, not to the person who made it, and stays when they leave.
-- * `intelligence_versions` holds each chosen or accepted design with its plan and its price. A row
--   is written once: a price a customer has seen is never changed under it.
-- * `intelligence_rate_books` is the firm's own prices. One row a firm; `revision` counts its changes.
-- * Every table has `firm_id`, first in every key, so that nothing is ever found by its id alone.
--   0464 adds the database row rules for all three.
--
-- Rollback (forward-only migrator): a later migration drops the three tables and the function.

CREATE TABLE intelligence_projects (
  firm_id             uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  id                  uuid        NOT NULL,
  title               text        NOT NULL,
  body                jsonb       NOT NULL,
  current_version     integer,
  total_paise         bigint,
  rates_name          text,
  revision            integer     NOT NULL DEFAULT 1,
  created_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  updated_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (firm_id, id),
  CONSTRAINT intelligence_projects_title_ck    CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  CONSTRAINT intelligence_projects_body_ck     CHECK (jsonb_typeof(body) = 'object' AND pg_column_size(body) <= 2000000),
  CONSTRAINT intelligence_projects_versions_ck CHECK (NOT body ? 'versions'),
  CONSTRAINT intelligence_projects_total_ck    CHECK (total_paise IS NULL OR total_paise >= 0),
  CONSTRAINT intelligence_projects_revision_ck CHECK (revision >= 1)
);
CREATE INDEX intelligence_projects_recent_idx ON intelligence_projects (firm_id, updated_at DESC);
CREATE INDEX intelligence_projects_creator_idx ON intelligence_projects (created_by_user_id);
CREATE INDEX intelligence_projects_editor_idx ON intelligence_projects (updated_by_user_id);

CREATE TABLE intelligence_versions (
  firm_id             uuid        NOT NULL,
  project_id          uuid        NOT NULL,
  n                   integer     NOT NULL,
  body                jsonb       NOT NULL,
  total_paise         bigint      NOT NULL,
  created_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (firm_id, project_id, n),
  CONSTRAINT intelligence_versions_project_fk FOREIGN KEY (firm_id, project_id)
    REFERENCES intelligence_projects (firm_id, id) ON DELETE CASCADE,
  CONSTRAINT intelligence_versions_n_ck     CHECK (n BETWEEN 1 AND 500),
  CONSTRAINT intelligence_versions_body_ck  CHECK (jsonb_typeof(body) = 'object' AND pg_column_size(body) <= 1000000),
  CONSTRAINT intelligence_versions_total_ck CHECK (total_paise >= 0)
);
CREATE INDEX intelligence_versions_creator_idx ON intelligence_versions (created_by_user_id);

-- Only the erasure of an account may touch a version, and only to take the name off it.
CREATE FUNCTION intelligence_versions_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.firm_id, NEW.project_id, NEW.n, NEW.body, NEW.total_paise, NEW.created_at)
     IS DISTINCT FROM (OLD.firm_id, OLD.project_id, OLD.n, OLD.body, OLD.total_paise, OLD.created_at)
     OR NEW.created_by_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'intelligence_versions_frozen: a saved version is never changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER intelligence_versions_frozen BEFORE UPDATE ON intelligence_versions
  FOR EACH ROW EXECUTE FUNCTION intelligence_versions_frozen();

CREATE TABLE intelligence_rate_books (
  firm_id             uuid        PRIMARY KEY REFERENCES firms(id) ON DELETE CASCADE,
  book                jsonb       NOT NULL,
  revision            integer     NOT NULL DEFAULT 1,
  updated_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT intelligence_rate_books_book_ck CHECK (jsonb_typeof(book) = 'object' AND pg_column_size(book) <= 20000),
  CONSTRAINT intelligence_rate_books_revision_ck CHECK (revision >= 1)
);
CREATE INDEX intelligence_rate_books_editor_idx ON intelligence_rate_books (updated_by_user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON intelligence_projects, intelligence_rate_books TO tatva_app;
GRANT SELECT, INSERT, DELETE ON intelligence_versions TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON intelligence_projects, intelligence_versions, intelligence_rate_books TO tatva_worker;
