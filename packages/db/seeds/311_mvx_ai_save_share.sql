-- Seed 311 (AI-12, Tatva AI Save and share step, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_ai_save_share: the one Save and share sheet on the phone results
-- screen. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_ai_save_share', '{"enabled":false}',
   'AI-12: one Save and share step on the phone results screen; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
