-- Seed 392 (HZ-11, system-granted trust badges, 22 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. Stored off: the thresholds are estimates the founder has not confirmed.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_trust_badges', '{"enabled":false}',
   'HZ-11: system-granted trust badges; off until the phone walk and the founder confirms thresholds')
ON CONFLICT (key) DO NOTHING;
