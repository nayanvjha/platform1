-- Seed 194 (SMC-01, board sections and discovery from a board, 16 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * features.smc_board_sections: sections, search inside one board, the collage and the grouped export.
-- * features.smc_board_discovery: ideas and professionals for one board. Needs the first switch.
-- Both stored off until the founder's phone walk (doc 21 R3).
INSERT INTO settings (key, value, description) VALUES
  ('features.smc_board_sections', '{"enabled":false}',
   'SMC-01: board sections, search inside a board and the grouped export; off until the founder''s phone walk'),
  ('features.smc_board_discovery', '{"enabled":false}',
   'SMC-01: ideas and professionals for one board; needs smc_board_sections; off until the founder''s phone walk')
ON CONFLICT (key) DO NOTHING;
