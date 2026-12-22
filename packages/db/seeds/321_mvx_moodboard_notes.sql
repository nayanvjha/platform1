-- Seed 321 (MB-07, notes for the professional, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- features.mvx_moodboard_notes: GET /canvas/documents/{id}/notes-summary. Off until the phone walk.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_notes', '{"enabled":false}',
   'MB-07: sticky notes and open comments of a moodboard as lines for the professional; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
