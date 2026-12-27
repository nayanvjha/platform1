-- 0472 how long a task took, with every helper and break (27 Dec 2026).
-- Additive only; it needs the firm permissions of 0470.
--
-- * `firm_timings` is one timed task. Its times are not in it: they are worked out from the events.
-- * `firm_timing_events` is append only. Its id comes from the page, so a tap that is sent twice is
--   kept once. `at` is null when nobody can say when the tap was made; the stretch round it then
--   reads as unknown and is never counted as work. A correction is an event of its own.
-- * There is no column for a name, a price or a remark: `data` holds only the fixed words and numbers
--   the contract allows.
-- * Nothing is kept before the firm allows it (purpose `measure`), and nothing more after it is taken
--   back. The database refuses the row, so no route can forget to ask.
--
-- Rollback: a later migration drops both tables and the function, and puts the purpose check back.

ALTER TABLE firm_permissions DROP CONSTRAINT firm_permissions_purpose_ck,
  ADD CONSTRAINT firm_permissions_purpose_ck CHECK (purpose IN ('ai', 'support', 'measure'));

CREATE TABLE firm_timings (
  id                  uuid        PRIMARY KEY,
  firm_id             uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  project_id          uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  job_code            text        NOT NULL,
  method              text        NOT NULL,
  task                text        NOT NULL,
  release             text,
  started_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT firm_timings_code_ck    CHECK (job_code ~ '^J[0-9]{2}$'),
  CONSTRAINT firm_timings_method_ck  CHECK (method IN ('A', 'B', 'C', 'P')),
  CONSTRAINT firm_timings_task_ck    CHECK (task IN ('quotation', 'change', 'brief', 'find_differences',
                                                     'cut_list', 'setup', 'practice')),
  CONSTRAINT firm_timings_release_ck CHECK (char_length(release) <= 64)
);
CREATE INDEX firm_timings_firm_idx ON firm_timings (firm_id, created_at);
CREATE INDEX firm_timings_job_idx ON firm_timings (project_id, created_at);
CREATE INDEX firm_timings_person_idx ON firm_timings (started_by_user_id);

CREATE TABLE firm_timing_events (
  id          uuid        PRIMARY KEY,
  timing_id   uuid        NOT NULL REFERENCES firm_timings(id) ON DELETE CASCADE,
  seq         integer     NOT NULL,
  kind        text        NOT NULL,
  at          timestamptz,
  data        jsonb       NOT NULL DEFAULT '{}',
  user_id     uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT firm_timing_events_seq_uq  UNIQUE (timing_id, seq),
  CONSTRAINT firm_timing_events_kind_ck CHECK (kind IN ('start', 'switch', 'pause', 'resume', 'still',
                                                        'mistake', 'finish', 'amend', 'confirm')),
  CONSTRAINT firm_timing_events_at_ck   CHECK (at IS NULL OR at <= created_at),
  CONSTRAINT firm_timing_events_data_ck CHECK (jsonb_typeof(data) = 'object' AND pg_column_size(data) <= 500)
);
CREATE INDEX firm_timing_events_person_idx ON firm_timing_events (user_id);

CREATE FUNCTION firm_measure_permission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE firm uuid;
BEGIN
  IF TG_TABLE_NAME = 'firm_timings' THEN firm := NEW.firm_id;
  ELSE SELECT t.firm_id INTO firm FROM firm_timings t WHERE t.id = NEW.timing_id;
  END IF;
  IF tatva_firm_permission(firm, 'measure') IS NULL THEN
    RAISE EXCEPTION 'firm_measure_not_allowed: this firm has not allowed timing' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER firm_timings_permission BEFORE INSERT ON firm_timings
  FOR EACH ROW EXECUTE FUNCTION firm_measure_permission();
CREATE TRIGGER firm_timing_events_permission BEFORE INSERT ON firm_timing_events
  FOR EACH ROW EXECUTE FUNCTION firm_measure_permission();

-- What was recorded is never rewritten. The erasure of an account takes the person off it.
CREATE FUNCTION firm_record_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE person text := TG_ARGV[0];
BEGIN
  IF (to_jsonb(NEW) - person) IS DISTINCT FROM (to_jsonb(OLD) - person)
     OR to_jsonb(NEW) -> person <> 'null'::jsonb THEN
    RAISE EXCEPTION 'firm_record_frozen: a correction is a new row' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER firm_timings_frozen BEFORE UPDATE ON firm_timings
  FOR EACH ROW EXECUTE FUNCTION firm_record_frozen('started_by_user_id');
CREATE TRIGGER firm_timing_events_frozen BEFORE UPDATE ON firm_timing_events
  FOR EACH ROW EXECUTE FUNCTION firm_record_frozen('user_id');

ALTER TABLE firm_timings ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_timings FORCE ROW LEVEL SECURITY;
ALTER TABLE firm_timing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_timing_events FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON firm_timings USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
CREATE POLICY firm_open ON firm_timing_events
  USING (EXISTS (SELECT 1 FROM firm_timings t WHERE t.id = timing_id));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['firm_timings', 'firm_timing_events'] LOOP
    EXECUTE format('CREATE POLICY owner_task ON %I TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', t, current_user);
  END LOOP;
END $$;

GRANT SELECT, INSERT ON firm_timings, firm_timing_events TO tatva_app;
-- The API holds the row of a timing while a tap is added to it.
GRANT UPDATE (started_by_user_id) ON firm_timings TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON firm_timings, firm_timing_events TO tatva_worker;
