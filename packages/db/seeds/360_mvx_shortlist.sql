-- Seed 360 (HZ-08, shortlist and compare professionals in a project, 19 Dec 2026). Idempotent; runs in
-- every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_shortlist: the per-project shortlist and the facts-only compare.
-- Stored off until the phone walk passes. No legal gate.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_shortlist', '{"enabled":false}',
   'HZ-08: shortlist professionals on a project and compare up to three; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
