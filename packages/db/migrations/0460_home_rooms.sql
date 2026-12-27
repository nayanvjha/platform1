-- 0460 A member's own room, kept in their Tatva project (27 Dec 2026).
--
-- The project is a `home_projects` row and the room's plan is a `home_plans` row, as for every other
-- plan: this adds no second project and no second plan record. It keeps what a plan has no place for.
--
-- * `home_rooms` is the talk, the facts and the designs on offer for one plan. `plan_version` is the
--   plan version this room wrote last, so that an edit made in the Plan Studio since can be told.
-- * `home_room_versions` holds each chosen or accepted design with its price. A row is written once:
--   a price a person has seen is never changed under it. The plan in it is the one that was priced.
-- * A room is found by its owner and its id together, never by its id alone.
-- * Both go with the plan, and so with the account (the deletion job erases plans).
--
-- Rollback (forward-only migrator): a later migration drops the two tables and the function.

CREATE TABLE home_rooms (
  owner_user_id   uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id              uuid        NOT NULL,
  plan_id         uuid        NOT NULL UNIQUE REFERENCES home_plans(id) ON DELETE CASCADE,
  plan_version    integer     NOT NULL,
  body            jsonb       NOT NULL,
  current_version integer     NOT NULL,
  total_paise     bigint      NOT NULL,
  revision        integer     NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_user_id, id),
  CONSTRAINT home_rooms_body_ck     CHECK (jsonb_typeof(body) = 'object' AND pg_column_size(body) <= 2000000),
  CONSTRAINT home_rooms_versions_ck CHECK (NOT body ? 'versions'),
  CONSTRAINT home_rooms_counts_ck   CHECK (plan_version >= 1 AND current_version >= 1 AND revision >= 1 AND total_paise >= 0)
);

CREATE TABLE home_room_versions (
  owner_user_id uuid        NOT NULL,
  room_id       uuid        NOT NULL,
  n             integer     NOT NULL,
  body          jsonb       NOT NULL,
  total_paise   bigint      NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_user_id, room_id, n),
  CONSTRAINT home_room_versions_room_fk FOREIGN KEY (owner_user_id, room_id)
    REFERENCES home_rooms (owner_user_id, id) ON DELETE CASCADE,
  CONSTRAINT home_room_versions_n_ck     CHECK (n BETWEEN 1 AND 500),
  CONSTRAINT home_room_versions_body_ck  CHECK (jsonb_typeof(body) = 'object' AND pg_column_size(body) <= 1000000),
  CONSTRAINT home_room_versions_total_ck CHECK (total_paise >= 0)
);

CREATE FUNCTION home_room_versions_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'home_room_versions_frozen: a saved version is never changed'
    USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER home_room_versions_frozen BEFORE UPDATE ON home_room_versions
  FOR EACH ROW EXECUTE FUNCTION home_room_versions_frozen();

GRANT SELECT, INSERT, UPDATE, DELETE ON home_rooms TO tatva_app;
GRANT SELECT, INSERT, DELETE ON home_room_versions TO tatva_app;
GRANT SELECT, DELETE ON home_rooms, home_room_versions TO tatva_worker;
