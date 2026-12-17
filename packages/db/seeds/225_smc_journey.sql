-- Seed 225 (SMC-26, the home journey, 17 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_journey: stored off. Off: no progress card, no progress route and the boards and
--   projects are as they were. On only after the founder's walk on the iPhone, the low-end Android
--   and the web.
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_journey', '{"enabled":false}',
   'SMC-26: the five-step home journey card and the links between tools; off until the founder''s walk')
ON CONFLICT (key) DO NOTHING;
