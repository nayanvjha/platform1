-- Seed 224 (SMC-15, the Creative Canvas polish, 17 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_canvas_polish: stored off. Off: the web and phone canvas editors are as they were. On
--   only after the founder's walk on the web, the iPhone and the low-end Android.
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_canvas_polish', '{"enabled":false}',
   'SMC-15: the polished canvas chrome on web and phone; off until the founder''s walk')
ON CONFLICT (key) DO NOTHING;
