-- Seed 260 (HZ-07, professional profile page v2, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_profile_v2: GET /professionals/{slug}/page and the ordered profile page on the phone
-- and the web. Stored off until the phone and web walks pass. No legal gate of its own.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_profile_v2', '{"enabled":false}',
   'HZ-07: the professional profile page v2 (self-declared facts route); off until the walks pass')
ON CONFLICT (key) DO NOTHING;
