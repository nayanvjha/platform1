-- Seed 229 (AI-03, Tatva AI looks and room presets, 18 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_ai_looks: the preset message, the pooja line and the tested-first
-- order of looks on the phone. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_looks', '{"enabled":false}',
   'AI-03: room presets and tested looks on the phone; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
