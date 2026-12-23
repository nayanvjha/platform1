-- Seed 476 (INT-06, the start of a job, 23 Dec 2026). Idempotent; runs in every environment. No personal data, no secrets.
-- ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_job_start: the Job started screen with its first actions, the web job hub and the Monday update line. Stored off. No legal gate.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_job_start', '{"enabled":false}',
   'INT-06: Job started screen, web job hub and weekly update line; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
