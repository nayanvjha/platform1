-- 0240 (UX-04, TATVA-MVP-EXPERIENCE, 19 Dec 2026): "Not now" on the Home next-step card. One row per
-- (project, member, step): the step stays hidden for that member until `until`. Additive only; older
-- api and worker builds never read this table. Holds ids and a time, no personal data. Private per
-- member: the API only ever reads and writes the caller's own rows.

CREATE TABLE home_project_step_dismissals (
  home_project_id uuid        NOT NULL REFERENCES home_projects(id) ON DELETE CASCADE,
  user_id         uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  step_id         text        NOT NULL,
  until           timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT home_project_step_dismissals_step_ck CHECK (length(step_id) BETWEEN 1 AND 60),
  PRIMARY KEY (home_project_id, user_id, step_id)
);
CREATE INDEX home_project_step_dismissals_user_idx ON home_project_step_dismissals (user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON home_project_step_dismissals TO tatva_app;
GRANT SELECT ON home_project_step_dismissals TO tatva_admin;
GRANT SELECT, DELETE ON home_project_step_dismissals TO tatva_worker;
