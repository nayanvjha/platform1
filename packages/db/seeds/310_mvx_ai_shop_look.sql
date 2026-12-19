-- Seed 310 (AI-09, Tatva AI Shop the look, 19 Dec 2026). Idempotent; runs in every environment.
-- No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change.
-- features.mvx_ai_shop_look: the items of a concept with similar listed products. Stored off until
-- the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_shop_look', '{"enabled":false}',
   'AI-09: Shop the look, similar listed products per item of a concept; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
