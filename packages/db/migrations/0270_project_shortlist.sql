-- 0270 project shortlist (HZ-08, TATVA-MVP-EXPERIENCE, 19 Dec 2026). Additive only; older api and
-- worker builds never read this table.
--
-- A homeowner keeps up to 10 professionals on a project, each with an optional private note, and
-- compares up to 3 side by side. The list belongs to the project (one project, one list), so the
-- members of the project see it by their role; the professional never reads this table (no grant to
-- the worker, and no route returns it to a professional). The limit of 10 is enforced in the API
-- under a row lock on the project; the note length is checked here.
--
-- Rollback (forward-only migrator): switch `mvx_shortlist` off; a later migration drops the table.

CREATE TABLE project_shortlist (
  home_project_id  uuid        NOT NULL REFERENCES home_projects(id) ON DELETE CASCADE,
  professional_id  uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  added_by_user_id uuid        NOT NULL REFERENCES users(id),
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (home_project_id, professional_id),
  CONSTRAINT project_shortlist_note_ck CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 200)
);
CREATE INDEX project_shortlist_professional_idx ON project_shortlist (professional_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON project_shortlist TO tatva_app;
GRANT SELECT ON project_shortlist TO tatva_admin;
