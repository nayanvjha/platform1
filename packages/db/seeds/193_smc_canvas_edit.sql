-- Seed 193 (SMC-04, crop, flip, opacity and paste between canvases, 16 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_canvas_edit: stored off. On only after the founder's phone walk (doc 21 R3).
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_canvas_edit', '{"enabled":false}',
   'SMC-04: crop, flip, opacity and paste between canvases; off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
