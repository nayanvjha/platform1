-- Seed 251 (MB-01, one Moodboard entry, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_moodboard_entry: GET /canvas/documents?include=boards, POST /canvas/documents/from-board,
-- and the one Moodboard list and start sheet on phone and web. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_entry', '{"enabled":false}',
   'MB-01: one Moodboard list and start sheet, old boards opened as moodboards; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
