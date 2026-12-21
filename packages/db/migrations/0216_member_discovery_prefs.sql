-- 0216: PT-01 (TATVA-MVP-EXPERIENCE), the member's discovery preferences beside the picks.
--
-- Rooms, styles and trades a member picks are `user_interests` rows (0034: axes room, style and
-- category, source `chosen`, weight 1). This table holds the rest of the taste step, one row per
-- member: the city (a `localities.city_slug`), a budget feel (the four HZ-01 bands or not_sure),
-- whether they look as a homeowner or a professional, whether the first-run step was finished or
-- skipped, and the weekly "Tell us your taste" card in Ideas (last shown, dismissed for good).
--
-- Personal data, private to the member: the app reads and writes its own row; the worker reads it
-- to rank and deletes it on account erasure (J-10, `eraseUser`), since the tombstone user row keeps
-- the ON DELETE CASCADE idle. "Reset my taste" deletes the row (a hard delete).
-- Additive only: nothing reads it while `features.mvx_taste_onboarding` is off.

CREATE TABLE member_discovery_prefs (
  user_id            uuid        PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city_slug          text,
  budget_band        text,
  role_hint          text,
  onboarding         text,
  card_shown_at      timestamptz,
  card_dismissed_at  timestamptz,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_discovery_prefs_city_ck
    CHECK (city_slug IS NULL OR city_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT member_discovery_prefs_band_ck
    CHECK (budget_band IS NULL
           OR budget_band IN ('under_5l', '5_to_15l', '15_to_40l', '40l_plus', 'not_sure')),
  CONSTRAINT member_discovery_prefs_role_ck
    CHECK (role_hint IS NULL OR role_hint IN ('homeowner', 'professional')),
  CONSTRAINT member_discovery_prefs_onboarding_ck
    CHECK (onboarding IS NULL OR onboarding IN ('done', 'skipped'))
);
CREATE TRIGGER member_discovery_prefs_set_updated_at BEFORE UPDATE ON member_discovery_prefs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON member_discovery_prefs TO tatva_app;
GRANT SELECT, DELETE ON member_discovery_prefs TO tatva_worker;
