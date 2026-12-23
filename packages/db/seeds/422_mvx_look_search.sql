-- Seed 422 (INT-03, find professionals for a look, 22 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_look_search: off until the phone walk. No legal gate.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_look_search', '{"enabled":false}',
   'INT-03: professionals for a board or a photo; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
