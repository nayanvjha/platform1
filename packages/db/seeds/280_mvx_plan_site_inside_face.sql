-- Seed 280 (PS-03, site visit inside-face readings and owner corrections, 19 Dec 2026). Idempotent;
-- runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed
-- never undoes a staff change.
-- features.mvx_plan_site_inside_face: readings carry their basis and room, inside-face readings are
-- compared like for like, and the plan owner may apply a correction as a new version. It works only
-- while features.plan_site_visit is on, which waits for counsel (a legal gate). Stored off.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_plan_site_inside_face', '{"enabled":false}',
   'PS-03: inside-face site readings and owner-applied corrections; needs plan_site_visit (counsel gate); off')
ON CONFLICT (key) DO NOTHING;
