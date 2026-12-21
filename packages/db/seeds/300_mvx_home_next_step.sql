-- Seed 300 (UX-04, Home next step, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_home_next_step: GET /home-projects/{id}/next-step and POST .../next-step/dismiss.
-- Stored off until the phone walk passes. No legal gate, no new spend.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_home_next_step', '{"enabled":false}',
   'UX-04: one next step on Home, from the project records; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
