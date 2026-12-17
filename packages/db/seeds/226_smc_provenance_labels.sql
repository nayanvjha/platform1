-- Seed 226 (SMC-07 C, labels on pictures made with other tools, 17 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff
-- change.
-- * features.smc_provenance_labels: stored off. Production waits for counsel's wording (OD-15).
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_provenance_labels', '{"enabled":false}',
   'SMC-07: say when a picture''s own file declares AI; off until counsel agrees the wording (OD-15)')
ON CONFLICT (key) DO NOTHING;
