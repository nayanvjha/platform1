-- Seed 543 (2 Jan 2027). Idempotent; runs in every environment. The switch is off.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('features.lab_room_ideas', '{"enabled":false}',
   'Three ideas for the look of a planned bedroom, written by Tatva AI for named testers; needs lab_room_designs and lab_room_picture')
ON CONFLICT (key) DO NOTHING;
