-- Seed 231 (HZ-02, profile completeness, 18 Dec 2026). Idempotent; runs in every environment. No
-- personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_pro_completeness: GET /professionals/me/completeness (the profile minimum, worked
-- out on the fly; nothing stored). Stored off until the phone checklist and its walk pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_pro_completeness', '{"enabled":false}',
   'HZ-02: what a profile needs before the directory lists it; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
