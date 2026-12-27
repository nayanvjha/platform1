-- Seed 532 (27 Dec 2026). Idempotent; runs in every environment. The switch is off.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('features.lab_room_walk', '{"enabled":false}',
   'Walking through the planned room, with its light worked out on the person''s device; needs lab_room_page')
ON CONFLICT (key) DO NOTHING;
