-- Seed 534. Idempotent; runs in every environment.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
-- Nothing is written for room_talk in ai.capabilities, ai.limits or ai.routes: an older release
-- refuses a whole row that names a capability it does not know (seed 223).
INSERT INTO settings (key, value, description) VALUES
  ('features.lab_room_talk', '{"enabled":false}',
   'Tatva AI reads what a person says about their own room; off until the founder switches it on')
ON CONFLICT (key) DO NOTHING;
