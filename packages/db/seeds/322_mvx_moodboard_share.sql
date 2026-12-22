-- Seed 322 (MB-09, moodboard export footer and item list, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- features.mvx_moodboard_share: the footer and item list on a canvas PDF export. Off until the walk.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_share', '{"enabled":false}',
   'MB-09: PDF export footer band and the what-is-on-this-moodboard page; off until the walk')
ON CONFLICT (key) DO NOTHING;
