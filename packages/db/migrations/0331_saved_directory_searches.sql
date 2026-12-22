-- 0331 saved directory searches (HZ-06, TATVA-MVP-EXPERIENCE, 19 Dec 2026). Additive only; older api
-- and worker builds never read this table.
--
-- A member's own saved filter set from the directory (budget band, languages, styles, pincode and
-- so on), so the same search can be run again with one tap. `query` is the directory filter
-- vocabulary only (validated by the API; no cursor, no count flag). Private to the member; never
-- read by anyone else and never used to rank anyone. Deleted with the account (cascade).
--
-- Rollback (forward-only migrator): switch `mvx_saved_searches` off; a later migration drops the table.

CREATE TABLE IF NOT EXISTS saved_directory_searches (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       text        NOT NULL,
  query      jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saved_directory_searches_name_ck CHECK (char_length(name) BETWEEN 1 AND 60)
);
CREATE INDEX IF NOT EXISTS saved_directory_searches_user_idx ON saved_directory_searches (user_id, created_at DESC);

GRANT SELECT, INSERT, DELETE ON saved_directory_searches TO tatva_app;
GRANT SELECT ON saved_directory_searches TO tatva_admin;
