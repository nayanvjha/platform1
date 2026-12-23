-- Seed 486 (AI-05, 23 Dec 2026). Idempotent; runs in every environment. No personal data, no
-- secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a staff change. Stored off until the phone
-- walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_object_edit', '{"enabled":false}',
   'AI-05: tap one object and change it, with a preview; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
