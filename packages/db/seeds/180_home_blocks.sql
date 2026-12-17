-- Seed 180 (design parity R-05-home, screens 015 to 017, 14 Dec 2026).
-- Idempotent; runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a
-- reseed never undoes a staff change.
-- * home.blocks: the order of the signed-in Home's blocks per face, read by GET /me/home. The value
--   is the reference order (015 homeowner; 016 professional). It works round the open founder gate
--   D-NS-01 (what Home leads with): staff can reorder without a deploy, and the API falls back to
--   the same order in code (HOME_BLOCKS_DEFAULT) if this row is missing or does not parse.
INSERT INTO settings (key, value, description) VALUES
  ('home.blocks',
   '{"homeowner":["continue","projects","waiting","saved"],"professional":["continue","jobs","projects","waiting","saved"]}',
   'R-05-home: order of the signed-in Home blocks per face (D-NS-01 workaround)')
ON CONFLICT (key) DO NOTHING;
