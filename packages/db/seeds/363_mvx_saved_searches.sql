-- Seed 363 (HZ-06, saved directory searches, 19 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_saved_searches: a member keeps up to 10 named directory searches. Off until the walk.
-- No legal gate.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_saved_searches', '{"enabled":false}',
   'HZ-06: saved directory searches for a member; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
