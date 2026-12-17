-- Seed 195 (SMC-29, accessibility settings, 16 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_accessibility_settings: stored off. Off, the screens hide, the routes answer 404 and
--   the device's own settings apply; saved choices are kept and ignored.
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_accessibility_settings', '{"enabled":false}',
   'SMC-29: accessibility settings on web and phone; off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
