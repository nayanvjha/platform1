-- 0397 Tatva AI's own reading of the built-in sample rooms (TATVA-MVP-EXPERIENCE, 23 Dec 2026).
-- Additive only.
--
-- Choosing a sample room asked the model twice every time, for the same four pictures. One row is
-- one answer, kept the first time a sample is really checked (`check`) or read (`reading`) and used
-- again for everyone. The key is the picture's own bytes plus the prompt, provider and model asked,
-- so a new prompt or model asks again. Only the four pictures Tatva ships are ever written here: the
-- code compares the hash the file worker verified with a fixed list, so no member's photo, words or
-- id can reach this table and erasure has nothing to clear.
--
-- Rollback (forward-only migrator): an empty table means every sample is read as before.

CREATE TABLE sample_room_readings (
  sha256         text        NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  stage          text        NOT NULL CHECK (stage IN ('check', 'reading')),
  prompt_version text        NOT NULL CHECK (char_length(prompt_version) BETWEEN 1 AND 80),
  provider       text        NOT NULL,
  model_id       text        NOT NULL,
  answer         jsonb       NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sha256, stage, prompt_version, provider, model_id)
);

GRANT SELECT, INSERT ON sample_room_readings TO tatva_app, tatva_worker;
GRANT SELECT ON sample_room_readings TO tatva_admin;
