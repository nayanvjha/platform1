-- Seed 222 (SMC-07 A and B, web search suggestions and the Ideas city filter, 17 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_search_suggest: stored off. On only after the founder's walk (doc 21 R3).
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_search_suggest', '{"enabled":false}',
   'SMC-07: search suggestions on the website and the city filter for Ideas; off until the founder''s walk')
ON CONFLICT (key) DO NOTHING;
