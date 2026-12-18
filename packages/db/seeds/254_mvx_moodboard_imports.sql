-- Seed 254 (MB-03, moodboard Add sheet on the phone, 19 Dec 2026). Idempotent; runs in every
-- environment. No personal data, no secrets. ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- features.mvx_moodboard_imports: the phone editor's Add sheet over the existing canvas import routes.
-- Phone only. Stored off until the phone walk passes.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_imports', '{"enabled":false}',
   'MB-03: phone Add sheet (saved ideas, products, photos, project, camera); off until the phone walk')
ON CONFLICT (key) DO NOTHING;
