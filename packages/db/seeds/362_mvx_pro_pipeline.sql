-- Seed 362 (HZ-10, professional leads pipeline and response metrics, 19 Dec 2026). Idempotent; runs in
-- every environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a
-- staff change. features.mvx_pro_pipeline: the pipeline, notes and metrics for a professional.
-- Stored off until the phone walk passes. No legal gate.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_pro_pipeline', '{"enabled":false}',
   'HZ-10: professional leads pipeline, notes and response metrics; off until the phone walk')
ON CONFLICT (key) DO NOTHING;
