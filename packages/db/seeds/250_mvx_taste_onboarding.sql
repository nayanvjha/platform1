-- Seed 250 (PT-01, interest onboarding and the preference profile, 19 Dec 2026). Idempotent; runs
-- in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never
-- undoes a staff change.
-- features.mvx_taste_onboarding: GET, PUT and DELETE /studio/preferences/taste, the first-run taste
-- step and "Your taste" on the phone. Stored off until the phone step and its walk pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_taste_onboarding', '{"enabled":false}',
   'PT-01: first-run taste step and Your taste (rooms, styles, city, budget feel); off until the phone walk')
ON CONFLICT (key) DO NOTHING;
