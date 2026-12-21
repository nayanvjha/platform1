-- Seed 238 (AI-08, Tatva AI results on the phone, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_ai_results: Look A, B, C names and the refine line under the
-- picture. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_results', '{"enabled":false}',
   'AI-08: Look labels and the refine line under the picture on the phone; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
