-- Seed 252 (PT-06, search v2 with a scope, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_search_v2: the optional scope on POST /search/parse and its scope_chips. Stored off
-- until the phone search screen and its walk pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_search_v2', '{"enabled":false}',
   'PT-06: one search box with a scope (ideas, professionals, boards); off until the phone walk')
ON CONFLICT (key) DO NOTHING;
