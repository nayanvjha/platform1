-- Seed 323 (MB-08, Suggest with Tatva AI on a moodboard, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- features.mvx_moodboard_assist: stays off everywhere until the founder approves the model spend.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_assist', '{"enabled":false}',
   'MB-08: Suggest with Tatva AI on a moodboard; off until the founder approves the model spend')
ON CONFLICT (key) DO NOTHING;
