-- Seed 237 (AI-04, furnish or redesign in the Tatva AI room designer, 19 Dec 2026). Idempotent;
-- runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed
-- never undoes a staff change. features.mvx_ai_modes: the job cards of "Redesign my room" on the
-- phone. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_modes', '{"enabled":false}',
   'AI-04: furnish or redesign job cards in the room designer on the phone; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
