-- Seed 239 (AI-06, walls, floor and light in the Tatva AI room designer, 19 Dec 2026). Idempotent;
-- runs in every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed
-- never undoes a staff change. features.mvx_ai_surfaces: the walls, floor, palette and light
-- choices on the Look step. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_surfaces', '{"enabled":false}',
   'AI-06: walls, floor, palette and light in the room designer on the phone; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
