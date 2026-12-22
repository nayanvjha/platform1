-- Seed 241 (PT-04, save flow v2, 19 Dec 2026). Idempotent; runs in every environment. No personal
-- data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_save_v2: the save sheet proposes the idea's room section and files the item there.
-- Needs features.smc_board_sections. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_save_v2', '{"enabled":false}',
   'PT-04: save into the room section of a board; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
