-- Seed 537 (29 Dec 2026). Idempotent; runs in every environment. The switch is off.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('features.lab_room_picture', '{"enabled":false}',
   'A realistic picture of a planned bedroom, for testers named in ai.credits; needs lab_room_page and a paid image model')
ON CONFLICT (key) DO NOTHING;
