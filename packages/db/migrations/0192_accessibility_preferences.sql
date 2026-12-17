-- 0192 accessibility preferences (SMC-29, TATVA-DOCS/50 SMC-29-accessibility-settings.md).
-- Additive only: one new table, no existing row changes. One row per account, homeowner or
-- professional, written only by its owner. An account with no row follows its device in everything.
-- Holds choices only (text size step, motion, contrast, vibration, video autoplay), no personal data.
--
-- Erasing an account keeps the users row as a tombstone, so the worker deletes this row itself.
--
-- Rollback strategy (forward-only migrator): a later migration DROP TABLE accessibility_preferences.

CREATE TABLE accessibility_preferences (
  user_id    uuid        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  text_step  smallint    NOT NULL DEFAULT 0,
  motion     text        NOT NULL DEFAULT 'system',
  contrast   text        NOT NULL DEFAULT 'system',
  haptics    boolean     NOT NULL DEFAULT true,
  autoplay   boolean     NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accessibility_preferences_text_ck     CHECK (text_step BETWEEN 0 AND 2),
  CONSTRAINT accessibility_preferences_motion_ck   CHECK (motion IN ('system', 'reduce', 'full')),
  CONSTRAINT accessibility_preferences_contrast_ck CHECK (contrast IN ('system', 'high'))
);
CREATE TRIGGER accessibility_preferences_set_updated_at BEFORE UPDATE ON accessibility_preferences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON accessibility_preferences TO tatva_app, tatva_admin, tatva_worker;
