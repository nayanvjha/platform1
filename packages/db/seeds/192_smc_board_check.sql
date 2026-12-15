-- Seed 192 (SMC-09, Check this board, 16 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_board_check: stored off. On only after the founder's phone walk (doc 21 R3).
-- The essentials table (canvas.board_check_essentials) is not stored: the code default applies until
-- staff set their own.
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_board_check', '{"enabled":false}',
   'SMC-09: Check this board on the web and phone canvas; off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
