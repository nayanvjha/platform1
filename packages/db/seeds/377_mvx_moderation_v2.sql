-- Seed 377 (PT-10, moderation v2, 21 Dec 2026). Idempotent; runs in every environment. No personal
-- data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_moderation_v2: the "Shows my home or my details" report reason, which holds the
-- content at once. Stored off until the phone walk passes; the public notice form stays off in
-- production until counsel signs (CQ-05, CQ-07).
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moderation_v2', '{"enabled":false}',
   'PT-10: privacy report reason and moderation v2; off until the phone walk, counsel gate for the notice form')
ON CONFLICT (key) DO NOTHING;
