-- Seed 251 (PT-02, personalised Ideas feed with explained ranking, 19 Dec 2026). Idempotent; runs
-- in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never
-- undoes a staff change.
-- features.mvx_feed_personalise: the member's own order on GET /canvas/feed, GET
-- /canvas/feed/why/{ideaId}, POST and DELETE /ideas/{id}/see-fewer. Stored off until the phone menu
-- and its walk pass.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_feed_personalise', '{"enabled":false}',
   'PT-02: personalised Ideas order from explicit picks, Why and See fewer; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
