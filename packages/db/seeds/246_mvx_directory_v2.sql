-- Seed 246 (HZ-06, directory v2, 19 Dec 2026). Idempotent; runs in every environment. No personal
-- data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_directory_v2: POST /professionals/directory, the v2 hard filters (budget band,
-- languages, styles, reply time, pincode) and the reasons on each card. Stored off until the phone
-- and web walks pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_directory_v2', '{"enabled":false}',
   'HZ-06: directory filters and explained results; off until the phone and web walks pass')
ON CONFLICT (key) DO NOTHING;
