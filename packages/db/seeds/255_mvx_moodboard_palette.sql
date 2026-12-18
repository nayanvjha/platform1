-- Seed 255 (MB-05, moodboard palette from a photo, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- features.mvx_moodboard_palette: POST /canvas/documents/{id}/elements/{elementId}/palette and the phone's
-- "Colours from this photo". Measured by code. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_palette', '{"enabled":false}',
   'MB-05: up to five colours of a photo on a moodboard, measured by code; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
