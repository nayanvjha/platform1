-- 0395 Tatva AI pictures and products chosen for a home project (INT-02, TATVA-MVP-EXPERIENCE,
-- 23 Dec 2026). Additive only.
--
-- One row is one choice: a picture the member likes (`concept`), the one direction for a room
-- (`selected`) or a product they picked (`product`). It points at the project's own asset, which
-- points at the picture; nothing is copied. `room_name` is written by the server with the key, so
-- the words stay right when the plan changes. `label_key` is part of the record: a Tatva AI picture
-- always has it. Removing sets `removed_at`; it can come back for 30 days.
--
-- At most one live `selected` per room. The whole home is a null `room_key`, so the index uses
-- coalesce: without it Postgres would allow any number of null rooms.
--
-- Erasure (J-10): a person's own projects take their rows with them (cascade), rows the person made
-- on other people's projects are deleted, and a note they wrote on another person's row is cleared.
--
-- Rollback (forward-only migrator): nothing reads the table while features.mvx_ai_project_records
-- is off; a later migration drops it.

CREATE TABLE project_ai_selections (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  home_project_id uuid        NOT NULL REFERENCES home_projects(id) ON DELETE CASCADE,
  asset_id        uuid        NOT NULL REFERENCES project_assets(id) ON DELETE CASCADE,
  room_key        text        CHECK (room_key IS NULL OR room_key ~ '^(r:[A-Za-z0-9_-]{1,64}|t:[a-z_]{1,40})$'),
  room_name       text        NOT NULL CHECK (char_length(room_name) BETWEEN 1 AND 120),
  role            text        NOT NULL CHECK (role IN ('concept', 'selected', 'product')),
  source_run_id   uuid        REFERENCES ai_runs(id) ON DELETE SET NULL,
  label_key       text        CHECK (label_key IS NULL OR label_key = 'ai_concept'),
  note            text        CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 140),
  note_by         uuid        REFERENCES users(id),
  created_by      uuid        NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  removed_at      timestamptz,
  CONSTRAINT project_ai_selections_label_ck CHECK (role = 'product' OR label_key IS NOT NULL),
  CONSTRAINT project_ai_selections_note_ck CHECK ((note IS NULL) = (note_by IS NULL))
);

CREATE UNIQUE INDEX project_ai_selections_room_uq
  ON project_ai_selections (home_project_id, coalesce(room_key, ''))
  WHERE role = 'selected' AND removed_at IS NULL;
CREATE UNIQUE INDEX project_ai_selections_asset_uq
  ON project_ai_selections (home_project_id, asset_id, coalesce(room_key, ''))
  WHERE removed_at IS NULL;
CREATE INDEX project_ai_selections_project_idx
  ON project_ai_selections (home_project_id, created_at DESC);
CREATE INDEX project_ai_selections_asset_idx ON project_ai_selections (asset_id);
CREATE INDEX project_ai_selections_created_by_idx ON project_ai_selections (created_by);

-- Only a person's session writes a choice, so the worker has no INSERT: it erases and clears notes.
GRANT SELECT, INSERT, UPDATE, DELETE ON project_ai_selections TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON project_ai_selections TO tatva_worker;
GRANT SELECT ON project_ai_selections TO tatva_admin;
