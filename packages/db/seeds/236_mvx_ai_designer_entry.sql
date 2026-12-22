-- Seed 236 (AI-01, the guided Tatva AI room designer entry, 19 Dec 2026). Idempotent; runs in
-- every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes
-- a staff change. features.mvx_ai_designer_entry: "Redesign my room" and its five steps on the
-- phone. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_designer_entry', '{"enabled":false}',
   'AI-01: Redesign my room, the five-step Tatva AI flow on the phone; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
