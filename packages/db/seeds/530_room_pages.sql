-- Seed 530 (27 Dec 2026). Idempotent; runs in every environment. Every switch is off.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('features.lab_room_page', '{"enabled":false}',
   'One bedroom as a plan, in 3D and with an example price; off until the founder switches it on'),
  ('features.lab_room_save', '{"enabled":false}',
   'A signed-in person keeps the room they designed in their own project; needs lab_room_page'),
  ('features.lab_room_looks', '{"enabled":false}',
   'A look chosen from pictures, seen on the room; needs lab_room_page'),
  ('features.lab_send_room', '{"enabled":false}',
   'One designed room sent to a professional, read before the yes and taken back at any time'),
  ('features.lab_quote_check', '{"enabled":false}',
   'What a quotation covers of the planned room; no verdict on a price')
ON CONFLICT (key) DO NOTHING;
