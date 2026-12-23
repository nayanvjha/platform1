-- Seed 487 (AI-07, 23 Dec 2026). Idempotent; runs in every environment. No personal data, no
-- secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change. Stored off until the phone
-- walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_references', '{"enabled":false}',
   'AI-07: references from ideas and moodboards, and a design from a moodboard; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
