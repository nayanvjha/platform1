-- Seed 168 (SMC-17, shared Studio, moodboard and community design layer, 13 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_design_layer: stored off. The layer is inert until a screen uses it; a screen uses
--   it only when its own flag and this one are on. On only after the founder's phone walk (doc 21 R3).
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_design_layer', '{"enabled":false}',
   'SMC-17: shared Studio and community design layer; off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
