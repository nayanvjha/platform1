-- Seed 253 (MB-04, moodboard editing aids on the phone, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- features.mvx_moodboard_editing: smart guides, two-finger fit and the locked-item word in the phone
-- editor. Phone only. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_editing', '{"enabled":false}',
   'MB-04: phone editing aids (smart guides, two-finger fit, locked word); off until the phone walk')
ON CONFLICT (key) DO NOTHING;
