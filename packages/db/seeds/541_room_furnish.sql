-- Seed 541 (31 Dec 2026). Idempotent; runs in every environment. The switch is off.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('features.lab_room_furnish', '{"enabled":false}',
   'Furniture, walls and ceiling designed for a planned bedroom, beside the plain designs; needs lab_room_designs')
ON CONFLICT (key) DO NOTHING;
