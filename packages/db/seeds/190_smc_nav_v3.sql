-- Seed 190 (SMC-16 Revision V4, navigation V3, 15 Dec 2026). SMC seeds start at 190: AHS reserves
-- 167 to 179 and design parity 180 to 189.
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_nav_v3: stored off. Off means today's web header, member rail and phone tab bars,
--   unchanged. On only after the founder's phone walk (doc 21 R3).
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_nav_v3', '{"enabled":false}',
   'SMC-16: navigation V3 (Community, Create, regrouped header and tabs); off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
