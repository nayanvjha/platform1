-- 0334 saved professionals (HZ-08 FR-1, 22 Dec 2026): what a member with no home project yet keeps,
-- until they add it to a project's shortlist. Additive only. Rows follow the member and the
-- professional.
--
-- Rollback (forward-only migrator): switch `mvx_shortlist` off; a later migration drops the table.

CREATE TABLE saved_professionals (
  user_id         uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, professional_id)
);

GRANT SELECT, INSERT, DELETE ON saved_professionals TO tatva_app;
GRANT SELECT, DELETE ON saved_professionals TO tatva_worker;
GRANT SELECT ON saved_professionals TO tatva_admin;
