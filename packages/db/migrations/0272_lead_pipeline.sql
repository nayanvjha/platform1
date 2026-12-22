-- 0272 leads pipeline (HZ-10, TATVA-MVP-EXPERIENCE, 19 Dec 2026). Additive only; older api and worker
-- builds never read these tables.
--
-- The stage of a lead is derived from facts (a first reply, a sent estimate, an accepted job, a
-- decline) unless the professional moved it by hand; only a hand move is stored (`lead_pipeline`),
-- so nothing here has to be kept in step with the messaging code. Every hand move is recorded
-- (`lead_stage_events`). A private note per lead (`lead_notes`) is the professional's own: never
-- shown to the homeowner and never exported.
--
-- Rollback (forward-only migrator): switch `mvx_pro_pipeline` off; a later migration drops the tables.

CREATE TABLE lead_pipeline (
  conversation_id uuid        PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  stage           text        NOT NULL,
  changed_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lead_pipeline_stage_ck CHECK (stage IN
    ('new','contacted','site_visit','quote_sent','negotiating','won','lost'))
);
CREATE INDEX lead_pipeline_professional_idx ON lead_pipeline (professional_id, stage);

CREATE TABLE lead_stage_events (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  from_stage      text        NOT NULL,
  to_stage        text        NOT NULL,
  actor           text        NOT NULL DEFAULT 'professional',
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lead_stage_events_actor_ck CHECK (actor IN ('professional', 'system'))
);
CREATE INDEX lead_stage_events_conversation_idx ON lead_stage_events (conversation_id, created_at);

CREATE TABLE lead_notes (
  conversation_id uuid        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  body            text        NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, professional_id),
  CONSTRAINT lead_notes_body_ck CHECK (char_length(body) BETWEEN 1 AND 500)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON lead_pipeline, lead_notes TO tatva_app;
GRANT SELECT, INSERT ON lead_stage_events TO tatva_app;
GRANT SELECT ON lead_pipeline, lead_stage_events TO tatva_admin;
