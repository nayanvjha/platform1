-- 0414 single-picture ratings of an evaluation run (AI-11 FR-4, TATVA-MVP-EXPERIENCE, 27 Dec 2026).
-- Additive only; older api and worker builds never read the table.
--
-- One row per rater and picture: the quality score, the style the rater picked from four without
-- being told which was asked for, and the flags for a moved window, a removed door or floating
-- furniture. `output_ref` is the opaque reference of one stored evaluation picture: no storage key,
-- provider or model is written here. The pictures are the evaluation's own, never a member's.
--
-- Rollback (forward-only migrator): older builds ignore the table; a later migration drops it.

CREATE TABLE ai_eval_image_ratings (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  eval_run_id     uuid        NOT NULL REFERENCES ai_eval_runs(id) ON DELETE CASCADE,
  case_id         text        NOT NULL,
  output_ref      text        NOT NULL,
  rater_staff_id  uuid        NOT NULL REFERENCES staff(id),
  quality         smallint    NOT NULL,
  style_choice    text,
  style_right     boolean,
  flags           text[]      NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ai_eval_image_ratings_quality_ck CHECK (quality BETWEEN 1 AND 5),
  CONSTRAINT ai_eval_image_ratings_style_ck   CHECK ((style_choice IS NULL) = (style_right IS NULL)),
  CONSTRAINT ai_eval_image_ratings_flags_ck
    CHECK (flags <@ ARRAY['window_moved', 'door_removed', 'furniture_floating']),
  CONSTRAINT ai_eval_image_ratings_uq UNIQUE (output_ref, rater_staff_id)
);
CREATE INDEX ai_eval_image_ratings_run_idx ON ai_eval_image_ratings (eval_run_id);
CREATE INDEX ai_eval_image_ratings_rater_idx ON ai_eval_image_ratings (rater_staff_id);

GRANT SELECT, INSERT ON ai_eval_image_ratings TO tatva_admin;
