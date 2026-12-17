-- 0144 site capture (P2.10 design parity, screens 106 to 111). A physical record of a home plan's rooms
-- as they are on site: photos, measured sizes and a note for each room. Behind
-- `features.plan_site_visit` (seed 050, BF-141 / DS-055), off everywhere until counsel reads the
-- wording. Additive only; no seed (the switch already exists).
--
-- No second rooms model (tracker decision 6): `room_id` is a room id inside the plan's own scene
-- (`PlanScene.rooms[].id`), checked against the current version by the API on every write. A room that
-- later leaves the plan keeps its rows, which simply stop being listed. A capture never changes the
-- plan and never writes a plan length's `site_verified` (only a site visit submit does, DS-055).
--
-- Why not `site_measurements` (0058): those rows belong to a professional's visit (`visit_id NOT NULL`),
-- compare a drawn wall (`drawn_mm`), and have no method, on-site confirmation, measurer or room.
--
-- * `site_capture_measurements`: one reading. `state` is recomputed by the API from `source` and
--   `on_site_confirmed` (D-TB-03): only a tape or laser reading taken in the room is site verified, and
--   the check below holds that even against a direct write. Length, width and height are one row per
--   room (a new reading replaces the old); walls, openings and other readings carry a name.
-- * `site_capture_photos`: the room's photos, the uploader's own `site_photo` files.
-- * `site_capture_notes`: the room's free-text note.
--
-- Rollback (forward-only migrator): a later migration DROPs the three tables.

CREATE TABLE site_capture_measurements (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id              uuid        NOT NULL REFERENCES home_plans(id) ON DELETE CASCADE,
  room_id              text        NOT NULL,
  kind                 text        NOT NULL,
  label                text,
  value_mm             integer     NOT NULL,
  source               text        NOT NULL,
  on_site_confirmed    boolean     NOT NULL DEFAULT false,
  state                text        NOT NULL,
  note                 text,
  measured_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT site_capture_measurements_room_ck CHECK (room_id ~ '^[a-z0-9_-]{1,40}$'),
  CONSTRAINT site_capture_measurements_kind_ck
    CHECK (kind IN ('length', 'width', 'height', 'wall', 'opening', 'other')),
  CONSTRAINT site_capture_measurements_label_ck CHECK (
    (kind IN ('length', 'width', 'height') AND label IS NULL)
    OR (kind IN ('wall', 'opening', 'other') AND label IS NOT NULL AND char_length(label) BETWEEN 1 AND 60)),
  CONSTRAINT site_capture_measurements_value_ck CHECK (value_mm BETWEEN 1 AND 100000),
  CONSTRAINT site_capture_measurements_source_ck CHECK (source IN ('tape', 'laser', 'assumed')),
  CONSTRAINT site_capture_measurements_state_ck CHECK (
    state = CASE WHEN source IN ('tape', 'laser') AND on_site_confirmed THEN 'site_verified'
                 ELSE 'estimated' END),
  CONSTRAINT site_capture_measurements_note_ck CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500)
);
CREATE INDEX site_capture_measurements_room_idx ON site_capture_measurements (plan_id, room_id, created_at);
CREATE UNIQUE INDEX site_capture_measurements_size_uq ON site_capture_measurements (plan_id, room_id, kind)
  WHERE kind IN ('length', 'width', 'height');
CREATE INDEX site_capture_measurements_user_idx ON site_capture_measurements (measured_by_user_id)
  WHERE measured_by_user_id IS NOT NULL;

CREATE TABLE site_capture_photos (
  plan_id           uuid        NOT NULL REFERENCES home_plans(id) ON DELETE CASCADE,
  room_id           text        NOT NULL,
  file_id           uuid        NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  added_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (plan_id, room_id, file_id),
  CONSTRAINT site_capture_photos_room_ck CHECK (room_id ~ '^[a-z0-9_-]{1,40}$')
);
CREATE INDEX site_capture_photos_file_idx ON site_capture_photos (file_id);
CREATE INDEX site_capture_photos_user_idx ON site_capture_photos (added_by_user_id)
  WHERE added_by_user_id IS NOT NULL;

CREATE TABLE site_capture_notes (
  plan_id             uuid        NOT NULL REFERENCES home_plans(id) ON DELETE CASCADE,
  room_id             text        NOT NULL,
  note                text        NOT NULL,
  updated_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (plan_id, room_id),
  CONSTRAINT site_capture_notes_room_ck CHECK (room_id ~ '^[a-z0-9_-]{1,40}$'),
  CONSTRAINT site_capture_notes_note_ck CHECK (char_length(note) BETWEEN 1 AND 500)
);
CREATE INDEX site_capture_notes_user_idx ON site_capture_notes (updated_by_user_id)
  WHERE updated_by_user_id IS NOT NULL;

-- Only the site capture service writes (the API); staff read only; the worker anonymises on erasure.
GRANT SELECT, INSERT, UPDATE ON site_capture_measurements, site_capture_notes TO tatva_app;
GRANT SELECT, INSERT ON site_capture_photos TO tatva_app;
GRANT DELETE ON site_capture_notes TO tatva_app;
GRANT SELECT ON site_capture_measurements, site_capture_photos, site_capture_notes TO tatva_admin;
GRANT SELECT, UPDATE, DELETE ON site_capture_measurements, site_capture_photos, site_capture_notes TO tatva_worker;
