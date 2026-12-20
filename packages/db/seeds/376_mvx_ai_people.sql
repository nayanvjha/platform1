-- Seed 376 (AI-PEOPLE, D-15, 20 Dec 2026). Idempotent; runs in every environment. No personal
-- data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_ai_people: off. While on, a member room photo with people in it is not refused at
-- the photo check, and the member chooses to keep or remove the people in the design. Staging walk
-- first; production needs founder or counsel review of the privacy-notice wording for people in
-- photos (D-15, D-12).
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_people', '{"enabled":false}',
   'AI-PEOPLE: room designer works on room photos with people (keep or remove); off, privacy wording gate')
ON CONFLICT (key) DO NOTHING;
