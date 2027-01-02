-- Seed 542 (2 Jan 2027). Idempotent; runs in every environment. Nobody is let in by it: testers only.
-- No personal data, no secrets, no rates. ON CONFLICT DO NOTHING.
INSERT INTO settings (key, value, description) VALUES
  ('ai.room_pictures', '{"open_to":"testers","each":2,"days":30,"a_day":10,"a_month":150}',
   'Pictures of a planned room: who may have them, how many for one person in so many days, and how many for everybody in a day and a month in India')
ON CONFLICT (key) DO NOTHING;
