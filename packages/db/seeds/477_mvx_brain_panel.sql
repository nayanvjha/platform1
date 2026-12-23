-- Seed 477 (INT-07, project journey and Brain panel, 23 Dec 2026). Idempotent; runs in every environment. No personal data, no secrets.
-- ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_brain_panel: the seven-step journey and the panel of what the project knows. Stored off. No legal gate.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_brain_panel', '{"enabled":false}',
   'INT-07: project journey stepper and Brain panel; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
