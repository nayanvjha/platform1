-- Seed 485 (INT-02, 23 Dec 2026). Idempotent; runs in every environment. No personal data, no
-- secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change. Stored off until the phone
-- walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_project_records', '{"enabled":false}',
   'INT-02: Tatva AI pictures and products chosen for a home project; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
