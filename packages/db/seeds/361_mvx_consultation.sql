-- Seed 361 (HZ-09, consultation request that carries the project, 19 Dec 2026). Idempotent; runs in
-- every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_consultation: the structured request on a first message. Stored off
-- until the phone walk passes. No legal gate; sharing a board or plan stays behind enquiry_project_share.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_consultation', '{"enabled":false}',
   'HZ-09: a structured consultation request that carries the project; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
